import { Cloud } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const DEFAULT_SERVER_NAME = "GoNet Drive";

interface ServerNameTextProps {
  /** Server name from the health endpoint. */
  name?: string | null;
  /** True while the server name is still being fetched. */
  loading?: boolean;
  className?: string;
  skeletonClassName?: string;
  /** Shown when the name is unavailable after loading completes. */
  fallback?: string;
}

/**
 * Renders the server name, or a cloud loading placeholder while it is being
 * fetched. Avoids flashing the hardcoded default name on first load.
 */
export function ServerNameText({
  name,
  loading = false,
  className,
  skeletonClassName,
  fallback = DEFAULT_SERVER_NAME,
}: ServerNameTextProps) {
  if (name) return <>{name}</>;
  if (!loading) return <>{fallback}</>;

  return (
    <span
      role="status"
      className={cn("inline-flex items-center gap-[0.45em] align-middle", className)}
    >
      <Cloud
        aria-hidden="true"
        className="h-[0.85em] w-[0.85em] shrink-0 animate-pulse text-muted-foreground/70"
      />
      <Skeleton className={cn("h-[0.65em] w-[5em] rounded-full", skeletonClassName)} />
      <span className="sr-only">Loading server name</span>
    </span>
  );
}
