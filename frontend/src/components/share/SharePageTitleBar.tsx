import { ShareModeToggle } from "./ShareModeToggle";
import { Logo } from "@/components/Logo";
import type { ShareAuthority } from "./shareAccess";

interface SharePageTitleBarProps {
  serviceName?: string;
  isHealthConnected: boolean;
  isWsConnected: boolean;
  authority: ShareAuthority;
}

export function SharePageTitleBar({
  serviceName,
  isHealthConnected,
  isWsConnected,
  authority,
}: SharePageTitleBarProps) {
  return (
    <div className="hidden md:flex h-14 border-b items-center justify-between px-4 bg-gradient-to-r from-background via-primary/[0.02] to-background shrink-0 z-10">
      <div className="flex items-center gap-3">
        <Logo className="w-10 h-10 object-contain shrink-0" />
        <h1 className="text-2xl font-bold text-foreground tracking-tight">{serviceName ?? "GoNet Drive"}</h1>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex flex-col gap-1 items-end">
          <div className="flex items-center gap-1.5" title={`API: ${isHealthConnected ? 'OK' : 'Error'}`}>
            <span className="text-[10px] text-muted-foreground/80 font-mono tracking-wider leading-none">/health</span>
            <div className={`w-1.5 h-1.5 rounded-full ${isHealthConnected ? 'bg-green-500 shadow-[0_0_4px_#22c55e]' : 'bg-red-500 shadow-[0_0_4px_#ef4444]'}`} />
          </div>
          {authority === 'modify' && (
            <div className="flex items-center gap-1.5" title={`WS: ${isWsConnected ? 'Connected' : 'Disconnected'}`}>
              <span className="text-[10px] text-muted-foreground/80 font-mono tracking-wider leading-none">WebSocket</span>
              <div className={`w-1.5 h-1.5 rounded-full ${isWsConnected ? 'bg-green-500 shadow-[0_0_4px_#22c55e]' : 'bg-red-500 shadow-[0_0_4px_#ef4444]'}`} />
            </div>
          )}
        </div>
        <div className="w-px h-6 bg-border mx-1 block"></div>
        <ShareModeToggle />
      </div>
    </div>
  );
}
