import * as TabsPrimitive from '@radix-ui/react-tabs';
import type { ComponentPropsWithoutRef } from 'react';

import { cn } from './cn';

export const Tabs = TabsPrimitive.Root;

export function TabsList({
  className,
  ...rest
}: ComponentPropsWithoutRef<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn('mb-6 flex flex-wrap gap-1 border-b border-line', className)}
      {...rest}
    />
  );
}

export function TabsTrigger({
  className,
  ...rest
}: ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        '-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium text-fg-muted',
        'hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
        'data-[state=active]:border-accent data-[state=active]:text-fg',
        className,
      )}
      {...rest}
    />
  );
}

export const TabsContent = TabsPrimitive.Content;
