import type { CoverShape } from "@/store/appStore";
import { cn } from "@/lib/utils";

export function getCoverShapeClass(shape: CoverShape, isPlaying = false): string {
  switch (shape) {
    case "square":
      return "rounded-[4px]";
    case "squircle":
      return "rounded-[28%]";
    case "circle":
      return "rounded-full";
    case "vinyl":
      return cn("rounded-full ring-2 ring-white/20", isPlaying && "animate-vinyl");
    case "rounded":
    default:
      return "rounded-2xl";
  }
}

export function getCompactCoverShapeClass(shape: CoverShape, isPlaying = false): string {
  switch (shape) {
    case "square":
      return "rounded-[3px]";
    case "squircle":
      return "rounded-[28%]";
    case "circle":
      return "rounded-full";
    case "vinyl":
      return cn("rounded-full", isPlaying && "animate-vinyl");
    case "rounded":
    default:
      return "rounded-lg";
  }
}
