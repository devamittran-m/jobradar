import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3", {
  variants: {
    variant: {
      default: "border-transparent bg-primary/10 text-accent-foreground",
      secondary: "border-transparent bg-secondary text-secondary-foreground",
      outline: "text-muted-foreground",
      success: "border-transparent bg-success/12 text-[oklch(0.42_0.12_150)]",
      warning: "border-transparent bg-warning/18 text-[oklch(0.45_0.11_60)]",
      destructive: "border-transparent bg-destructive/10 text-destructive",
      info: "border-transparent bg-[oklch(0.94_0.04_250)] text-[oklch(0.42_0.13_258)]",
      violet: "border-transparent bg-[oklch(0.94_0.04_300)] text-[oklch(0.45_0.15_300)]",
    },
  },
  defaultVariants: { variant: "default" },
});

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
