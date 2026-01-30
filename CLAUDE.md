# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Medical Image Viewer - A Next.js application for visualizing medical imaging data (NIfTI format) with AI-powered segmentation capabilities. The application supports both 3D volume data (NIfTI files) and 2D medical images (PNG/JPG), with multi-planar reconstruction (MPR) views for 3D data.

## Tech Stack

- **Framework**: Next.js 16.0.5 (App Router)
- **React**: 19.2.0 with React Compiler enabled
- **Language**: TypeScript 5.x (strict mode)
- **Styling**: Tailwind CSS v4
- **State Management**: Zustand 5.x
- **UI Components**: Radix UI primitives
- **Medical Imaging**: nifti-reader-js (NIfTI parsing), pako (gzip decompression)

## Development Commands

```bash
# Install dependencies
pnpm install

# Development server (uses Turbopack)
pnpm dev

# Production build
pnpm build

# Start production server
pnpm start

# Type checking
pnpm type-check

# Linting
pnpm lint
```

## Architecture Overview

### State Management

The application uses Zustand for global state management with two main stores:

1. **medical-store.ts** (`useMedicalStore`): Manages medical imaging data
   - `volumes`: Map of 3D NIfTI volume data
   - `images`: Map of 2D medical images
   - `currentDataId`: Currently selected data
   - `sliceIndices`: Current slice positions for each anatomical plane
   - Actions: `loadVolume()`, `loadImage()`, `setSliceIndex()`, `setCurrentPlane()`

2. **segmentation-store.ts** (`useSegmentationStore`): Manages AI segmentation
   - `results`: Map of segmentation results
   - `availableModels`: List of segmentation models
   - `showSegmentation`: Toggle segmentation overlay
   - `segmentationOpacity`: Overlay transparency (0-1)
   - Actions: `segment()`, `loadModels()`, `selectModel()`, `toggleSegmentation()`

### Medical Imaging Pipeline

**NIfTI Loading Flow** (app/lib/nifti-loader.ts):
1. Read file as ArrayBuffer
2. Decompress with pako if .gz extension
3. Validate NIfTI format with nifti-reader-js
4. Parse header and image data
5. Convert to typed array (Float32Array or Uint8Array)
6. Calculate window/level settings for optimal contrast
7. Return VolumeData object with unique ID

**Slice Extraction** (app/lib/slice-extractor.ts):
- Extracts 2D slices from 3D volume data
- Supports three anatomical planes:
  - **Axial**: XY plane (horizontal slices along Z-axis)
  - **Sagittal**: YZ plane (side view along X-axis)
  - **Coronal**: XZ plane (front view along Y-axis)
- Applies window/level transformation to map voxel values to 0-255 grayscale
- Returns ImageData ready for Canvas rendering

### Component Structure

```
app/
├── page.tsx                    # Main page with 3-panel layout
├── layout.tsx                  # Root layout
├── components/
│   ├── controls/
│   │   └── FileUploader.tsx    # File upload component
│   └── viewer/
│       ├── ImageViewer.tsx     # 2D image viewer
│       ├── SliceViewer.tsx     # Single slice viewer with controls
│       └── MultiPlaneViewer.tsx # 2x2 grid showing 3 orthogonal views
├── lib/
│   ├── nifti-loader.ts         # NIfTI file parsing
│   └── slice-extractor.ts      # 3D to 2D slice extraction
├── stores/
│   ├── medical-store.ts        # Medical data state
│   └── segmentation-store.ts   # Segmentation state
└── types/
    ├── medical.ts              # Medical imaging types
    └── segmentation.ts         # Segmentation types

components/ui/                  # Reusable UI components (shadcn/ui)
lib/utils.ts                    # cn() utility for className merging
```

### Key Type Definitions

**VolumeData** (app/types/medical.ts):
- `dimensions`: [width, height, depth] in voxels
- `spacing`: [x, y, z] physical spacing in mm
- `data`: Float32Array or Uint8Array of voxel values
- `windowWidth`/`windowLevel`: Display settings for grayscale mapping

**ViewPlane**: 'axial' | 'sagittal' | 'coronal'

### Window/Level System

Medical images use window/level (W/L) settings to map raw voxel values to displayable grayscale:
- **Window Width**: Range of values to display
- **Window Level**: Center of the display range
- Formula: `value = ((voxel - (level - width/2)) / width) * 255`
- Default: 60% of data range centered on mean value

## Code Conventions

### TypeScript

- Strict mode enabled (no `any`, no `@ts-ignore`)
- Path alias: `@/*` maps to project root
- Prefer `interface` over `type` for object shapes
- Export explicit return types for functions

### Import Order

1. React/Next imports
2. Third-party libraries
3. Absolute imports (`@/` alias)
4. Relative imports

### Component Pattern

```typescript
'use client'; // When using hooks/browser APIs

import { useEffect, useRef } from 'react';

interface Props {
  plane: ViewPlane;
}

export function ComponentName({ plane }: Props) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    // Effect with cleanup
    return () => {
      // Cleanup
    };
  }, [plane]);

  return <div className="flex flex-col h-full">{/* JSX */}</div>;
}
```

### Styling

- Use `cn()` from `@/lib/utils` for conditional classes
- Prefer semantic tokens: `bg-primary`, `text-muted-foreground`
- Common patterns:
  - Layout: `flex flex-col h-full`
  - Spacing: `p-4`, `gap-2`
  - Interactive: `hover:bg-primary/90 transition-colors`

### Comments

- Use Chinese comments for complex medical/business logic
- Keep comments concise and meaningful
- JSDoc for exported functions with @param and @returns

## Important Notes

- React Compiler is enabled in next.config.ts
- Canvas-based rendering for medical images
- Always clean up resources (URL.revokeObjectURL, event listeners)
- Medical data stored in Maps for efficient lookup by ID
- Segmentation features are placeholder implementations (TODO markers)

## Documentation Requirements

- Save all generated markdown documentation files to the `docs/` directory
