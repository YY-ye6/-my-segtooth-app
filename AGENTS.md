# AGENTS.md - Coding Guidelines for my-segtooth-app

## Project Overview

Medical Image Viewer - A Next.js application for visualizing medical imaging data (NIfTI format) with AI-powered segmentation capabilities.

## Tech Stack

- **Framework**: Next.js 16.0.5 (App Router)
- **React**: 19.2.0 with React Compiler enabled
- **Language**: TypeScript 5.x (strict mode)
- **Styling**: Tailwind CSS v4 + tw-animate-css
- **State**: Zustand 5.x
- **UI Components**: Radix UI primitives + shadcn/ui patterns
- **Medical Imaging**: nifti-reader-js, pako (gzip)

## Build Commands

```bash
# Development (Turbopack)
pnpm dev

# Production build
pnpm build

# Type checking
pnpm type-check

# Linting (ESLint 9 + eslint-config-next)
pnpm lint

# Start production server
pnpm start
```

## Code Style Guidelines

### TypeScript

- **Strict mode enabled** - no `any` types, no `@ts-ignore`
- Use explicit return types for exported functions
- Prefer `interface` over `type` for object shapes
- Path alias: `@/*` maps to root directory

### Naming Conventions

- **Components**: PascalCase (e.g., `FileUploader.tsx`)
- **Functions**: camelCase (e.g., `loadNiftiFile`)
- **Types/Interfaces**: PascalCase with descriptive names
- **Constants**: UPPER_SNAKE_CASE for true constants
- **Files**: kebab-case for non-component files

### Imports

```typescript
// 1. React/Next imports
import { useEffect, useRef } from 'react';
import type { Metadata } from "next";

// 2. Third-party libraries
import { create } from 'zustand';
import * as nifti from 'nifti-reader-js';

// 3. Absolute imports (@/ alias)
import { cn } from "@/lib/utils";
import { Slider } from '@/components/ui/slider';

// 4. Relative imports
import { useMedicalStore } from '../../stores/medical-store';
import { VolumeData } from '../types/medical';
```

### Component Patterns

```typescript
'use client'; // When using hooks/browser APIs

import { useEffect, useRef } from 'react';

interface Props {
  plane: ViewPlane;
}

export function SliceViewer({ plane }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  useEffect(() => {
    // Effect logic
  }, [plane]);

  return (
    <div className="flex flex-col h-full">
      {/* JSX */}
    </div>
  );
}
```

### Error Handling

- Use `try/catch` for async operations
- Log errors to console with context: `console.error('Action failed:', error)`
- Show user-friendly alerts for critical failures
- Always clean up resources (URL.revokeObjectURL, removeEventListener)

### State Management (Zustand)

```typescript
interface StoreState {
  data: Map<string, Data>;
  currentId: string | null;
  action: (file: File) => Promise<void>;
}

export const useStore = create<StoreState>((set) => ({
  data: new Map(),
  currentId: null,
  action: async (file) => {
    try {
      // Async logic
    } catch (error) {
      console.error('Error:', error);
    }
  },
}));
```

### Tailwind CSS

- Use `cn()` utility from `@/lib/utils` for conditional classes
- Prefer semantic color tokens: `bg-primary`, `text-muted-foreground`
- Common patterns:
  - Layout: `flex flex-col h-full`
  - Spacing: `p-4`, `gap-2`
  - Borders: `border rounded-lg`
  - Interactive: `hover:bg-primary/90 transition-colors`

### File Organization

```
app/
├── components/
│   ├── controls/      # User input components
│   └── viewer/        # Visualization components
├── lib/               # Utilities and helpers
├── stores/            # Zustand state stores
├── types/             # TypeScript definitions
├── page.tsx           # Main page
└── layout.tsx         # Root layout
components/ui/         # Reusable UI components
lib/
└── utils.ts           # Shared utilities (cn function)
```

### Documentation

- Add Chinese comments for complex medical/business logic
- Use JSDoc for exported functions with @param and @returns
- Keep comments concise and meaningful

### Performance

- Use `useCallback` for event handlers passed to children
- Use `useMemo` for expensive computations
- Prefer `useRef` over state for DOM elements
- Implement proper cleanup in useEffect return functions

## Documentation Requirements

- Save all generated markdown documentation files to the `docs/` directory
