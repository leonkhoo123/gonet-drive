import { useAppHealthContext } from "@/context/AppHealthContext";

export function useAppHealth() {
  const { healthData, isWsConnected, isHealthConnected, isHealthLoading } = useAppHealthContext();
  return { healthData, isWsConnected, isHealthConnected, isHealthLoading };
}
