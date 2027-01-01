import { type Puzzle, solvePuzzle } from "@/lib/lyrics/proof";

self.onmessage = ({ data }: MessageEvent<Puzzle>) => self.postMessage(solvePuzzle(data));
