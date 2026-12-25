import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";

import { cn } from "@/lib/utils";

const Popover = PopoverPrimitive.Root;

const PopoverTrigger = PopoverPrimitive.Trigger;

const PopoverAnchor = PopoverPrimitive.Anchor;

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = "center", sideOffset = 4, style, ...props }, ref) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      // Inline style, not a Tailwind utility: the animate-in/out utilities
      // below set their own animation-fill-mode as part of the same
      // generated stylesheet, and Tailwind's utility ordering (not class
      // order in this string) decided that rule wins, leaving fill-mode as
      // "none" no matter where an `[animation-fill-mode:forwards]` class
      // was placed. An inline style always wins over any class, so it's
      // the only reliable way to keep this animation at its end state
      // instead of reverting to its start state (invisible) the instant
      // it "finishes" — see the data-[state=closed]:hidden note below for
      // the matching close-direction problem.
      style={{ animationFillMode: "forwards", ...style }}
      className={cn(
        // data-[state=closed]:hidden is a hard guarantee that a closed
        // popover disappears regardless of animation timing: Radix is
        // supposed to unmount this content once the exit animation's
        // `animationend` fires, but that handoff doesn't reliably happen
        // here, so without it a closed popover reverts to fully visible
        // and sits on screen indefinitely instead of disappearing.
        "z-[1000] w-72 rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl shadow-black/50 outline-none data-[state=closed]:hidden data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-popover-content-transform-origin)",
        className,
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName;

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor };
