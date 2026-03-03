import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs/promises';

/**
 * Segment API Route
 * 接收图像和文本提示，调用本地 conda psalm 环境执行分割
 */
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const image = formData.get('image') as File;
    const textPrompt = formData.get('textPrompt') as string;
    const modelId = formData.get('modelId') as string;
    const targetModeRaw = formData.get('targetMode');
    const targetMode =
      targetModeRaw === 'multi' || targetModeRaw === 'single'
        ? targetModeRaw
        : 'single';

    if (!image || !textPrompt) {
      return NextResponse.json(
        { error: 'Missing required fields: image or textPrompt' },
        { status: 400 }
      );
    }

    // 使用项目目录下的 debug 文件夹（便于查看调试文件）
    const debugDir = path.join(process.cwd(), 'debug');
    const timestamp = Date.now();
    const sessionDir = path.join(debugDir, `segment-${timestamp}`);
    const inputPath = path.join(sessionDir, 'input.png');
    const outputDir = path.join(sessionDir, 'output');

    // 创建目录（先创建 sessionDir，再创建 outputDir）
    await fs.mkdir(sessionDir, { recursive: true });
    await fs.mkdir(outputDir, { recursive: true });

    // 保存上传的图像
    const buffer = Buffer.from(await image.arrayBuffer());
    await fs.writeFile(inputPath, buffer);

    // 配置（这些应该从配置文件读取）
    const CONDA_ENV = 'psalm'; // 你的 conda 环境名称
    const PYTHON_SCRIPT = path.join(process.cwd(), 'scripts', 'run_segmentation.py');

    // 使用 spawn 流式读取 stdout/stderr，避免 exec 的 maxBuffer 限制
    console.log('Starting model inference...');
    const stderrChunks: string[] = [];
    const stdoutChunks: string[] = [];
    const MAX_CAPTURED_CHARS = 32_000;

    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        'conda',
        ['run', '-n', CONDA_ENV, 'python', PYTHON_SCRIPT, inputPath, textPrompt, outputDir, targetMode],
        {
          env: {
            ...process.env,
            PYTHONUNBUFFERED: '1',
          },
        }
      );

      const timeoutMs = 300000;
      const timeoutId = setTimeout(() => {
        stderrChunks.push(`Process timeout after ${timeoutMs}ms`);
        child.kill('SIGKILL');
      }, timeoutMs);

      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');

      child.stdout.on('data', (chunk: string) => {
        // 仍然保留少量 stdout 用于调试（脚本现在只会输出轻量 JSON）
        stdoutChunks.push(chunk);
        if (stdoutChunks.join('').length > MAX_CAPTURED_CHARS) {
          stdoutChunks.splice(0, Math.max(0, stdoutChunks.length - 5));
        }
      });

      child.stderr.on('data', (chunk: string) => {
        stderrChunks.push(chunk);
        if (stderrChunks.join('').length > MAX_CAPTURED_CHARS) {
          stderrChunks.splice(0, Math.max(0, stderrChunks.length - 5));
        }
      });

      child.on('error', (err) => {
        clearTimeout(timeoutId);
        reject(err);
      });

      child.on('close', (code, signal) => {
        clearTimeout(timeoutId);
        if (code === 0) {
          resolve();
          return;
        }
        const stderrTail = stderrChunks.join('').trim();
        const stdoutTail = stdoutChunks.join('').trim();
        reject(
          new Error(
            `Segmentation process failed (code=${code}, signal=${signal}).` +
              (stderrTail ? `\nSTDERR:\n${stderrTail}` : '') +
              (stdoutTail ? `\nSTDOUT:\n${stdoutTail}` : '')
          )
        );
      });
    });

    // 结果从文件读取（避免 stdout 过大）
    const outputPath = path.join(outputDir, 'segmentation_result.json');
    const resultRaw = await fs.readFile(outputPath, 'utf8');
    const result = JSON.parse(resultRaw) as {
      error?: string;
      masks: unknown;
      mask_shape: [number, number];
      num_masks: number;
      model_id: string;
      total_candidates: number;
      confidence_threshold: number;
    };

    if (result.error) {
      throw new Error(result.error);
    }

    // 保留调试文件供检查
    console.log('Debug files preserved at:', sessionDir);

    // 适配新的多目标返回格式
    return NextResponse.json({
      success: true,
      result: {
        id: crypto.randomUUID(),
        masks: result.masks, // 多个掩码数组
        maskShape: result.mask_shape,
        numMasks: result.num_masks,
        metadata: {
          modelId: modelId || result.model_id,
          prompt: textPrompt,
          timestamp: new Date().toISOString(),
          totalCandidates: result.total_candidates,
          confidenceThreshold: result.confidence_threshold,
        },
      },
    });

  } catch (error) {
    console.error('Segmentation API error:', error);
    return NextResponse.json(
      {
        error: 'Segmentation failed',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
