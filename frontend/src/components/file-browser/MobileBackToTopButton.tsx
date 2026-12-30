import { ArrowUpToLine } from "lucide-react";
import { Button } from "@/components/ui/button";

interface MobileBackToTopButtonProps {
  scrollElement: HTMLElement | null;
  isVisible: boolean;
}

export function MobileBackToTopButton({
  scrollElement,
  isVisible,
}: MobileBackToTopButtonProps) {
  if (!isVisible) return null;

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (!scrollElement) return;

    try {
      if (typeof scrollElement.scrollTo === "function") {
        scrollElement.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        scrollElement.scrollTop = 0;
      }
    } catch {
      scrollElement.scrollTop = 0;
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label="Back to top"
      title="Back to top"
      data-mobile-back-to-top
      onClick={handleClick}
      className="mobile-chrome-surface absolute bottom-[calc(2.75rem+env(safe-area-inset-bottom))] left-1/2 z-40 h-11 w-11 -translate-x-1/2 rounded-full border border-border/60 p-0 text-card-foreground shadow-md md:hidden"
    >
      <ArrowUpToLine className="size-5" />
    </Button>
  );
}
