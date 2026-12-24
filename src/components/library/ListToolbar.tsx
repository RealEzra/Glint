import { ArrowDownAZ, ArrowUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Letter } from "@/lib/local/libraryIndex";

/** Stays in view while its list scrolls, so jumping again never needs a trip back to the top. */
export function ListToolbar({ children }: { children: React.ReactNode }) {
  return <div className="sticky top-0 z-10 -mx-2 flex items-center gap-2 rounded-b-2xl bg-background/90 px-2 py-2 backdrop-blur-md">{children}</div>;
}

export function SortMenu<T extends string>({ options, value, onChange }: { options: readonly { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="rounded-full">
          <ArrowUpDown /> <span className="sr-only sm:not-sr-only">Sort by</span> {options.find((o) => o.id === value)?.label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={value} onValueChange={(id) => onChange(id as T)}>
          {options.map((o) => <DropdownMenuRadioItem key={o.id} value={o.id}>{o.label}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Goes to the first entry with a letter. Typing the letter works too once it's open. */
export function LetterMenu({ letters, onJump }: { letters: Letter[]; onJump: (index: number) => void }) {
  if (letters.length < 2) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Jump to a letter" title="Jump to a letter"><ArrowDownAZ /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="grid grid-cols-6">
        {letters.map(({ letter, index }) => (
          <DropdownMenuItem key={letter} className="h-10 w-10 justify-center p-0 font-semibold" onSelect={() => onJump(index)}>{letter}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
