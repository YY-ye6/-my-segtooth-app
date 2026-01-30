import { NextRequest, NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';

const execAsync = promisify(exec);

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

    // 方案1: 使用 conda run（不需要激活环境，直接运行）
    const command = `conda run -n ${CONDA_ENV} python "${PYTHON_SCRIPT}" "${inputPath}" "${textPrompt}" "${outputDir}"`;

    // 方案2: 如果方案1不行，可以先运行 'which conda' 找到正确的路径
    // 或者手动指定 python 路径：
    // const command = `/home/liuziye/anaconda3/envs/psalm/bin/python "${PYTHON_SCRIPT}" "${inputPath}" "${textPrompt}" "${outputDir}"`;

    console.log('Executing segmentation command:', command);

    // 执行分割
    console.log('Starting model inference...');
    const { stdout, stderr } = await execAsync(command, {
      timeout: 300000, // 5分钟超时（模型加载需要时间）
      maxBuffer: 10 * 1024 * 1024, // 10MB缓冲区（用于大型mask数据）
      shell: '/bin/bash',
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
      },
    });

    // 记录完整的输出用于调试
    console.log('=== STDOUT ===');
    console.log(stdout);
    console.log('=== STDERR ===');
    console.log(stderr || '(empty)');
    console.log('==============');

    if (stderr) {
      console.error('Segmentation stderr:', stderr);
    }

    // 解析结果 - 处理可能的多行输出，只取最后一行有效的 JSON
    let result;
    const lines = stdout.trim().split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (line && line.startsWith('{')) {
        try {
          result = JSON.parse(line);
          console.log('Parsed JSON from line', i + 1);
          break;
        } catch {
          continue;
        }
      }
    }

    if (!result) {
      throw new Error('Failed to parse JSON result from stdout');
    }

    if (result.error) {
      throw new Error(result.error);
    }

    // 保留调试文件供检查
    console.log('Debug files preserved at:', sessionDir);

    return NextResponse.json({
      success: true,
      result: {
        id: crypto.randomUUID(),
        mask: result.mask, // base64 编码的掩码
        dimensions: result.mask_shape,
        confidence: result.confidence,
        metadata: {
          modelId: modelId || result.model_id,
          prompt: textPrompt,
          timestamp: new Date().toISOString(),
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
