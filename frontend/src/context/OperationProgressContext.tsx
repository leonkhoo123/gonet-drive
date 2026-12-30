import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { wsClient, type OperationMessage } from '../api/wsClient';

interface OperationProgressContextType {
    operations: Record<string, OperationMessage>;
    clearCompleted: () => void;
    dismissOperation: (opId: string) => void;
    addOrUpdateOperation: (msg: OperationMessage) => void;
}

const OperationProgressContext = createContext<OperationProgressContextType | undefined>(undefined);

const RESYNC_TIMEOUT_MS = 5000;

const isPendingStatus = (status: OperationMessage['opStatus']) =>
    status === 'queued' || status === 'starting' || status === 'in-progress' || status === 'waiting';

// Uploads are driven entirely by the client: the server has no operation
// metadata for them, so check_progress can never confirm or reject them.
// Removing them on reconnect would wipe queued uploads while leaving the
// currently uploading one (re-added by its progress events) visible.
const isServerTrackedPending = (op: OperationMessage) =>
    op.opType !== 'upload' && isPendingStatus(op.opStatus);

export function OperationProgressProvider({ children }: { children: ReactNode }) {
    const [operations, setOperations] = useState<Record<string, OperationMessage>>({});
    const operationsRef = useRef<Record<string, OperationMessage>>({});
    const resyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    operationsRef.current = operations;

    useEffect(() => {
        const unsubscribe = wsClient.subscribe((msg: OperationMessage) => {
            if (msg.opId) {
                setOperations(prev => ({
                    ...prev,
                    [msg.opId]: msg
                }));
            }
        });

        return () => {
            unsubscribe();
        };
    }, []);

    useEffect(() => {
        const handleReconnected = () => {
            if (resyncTimerRef.current) {
                clearTimeout(resyncTimerRef.current);
                resyncTimerRef.current = null;
            }

            const ops = operationsRef.current;
            let pendingCount = 0;

            for (const opId in ops) {
                if (isServerTrackedPending(ops[opId])) {
                    pendingCount++;
                    wsClient.send({ type: 'check_progress', opId });
                }
            }

            if (pendingCount === 0) return;

            resyncTimerRef.current = setTimeout(() => {
                resyncTimerRef.current = null;
                setOperations(prev => {
                    const result: Record<string, OperationMessage> = {};
                    for (const key in prev) {
                        const op = prev[key];
                        if (!isServerTrackedPending(op)) {
                            result[key] = op;
                        }
                    }
                    return result;
                });
            }, RESYNC_TIMEOUT_MS);
        };

        window.addEventListener('ws-reconnected', handleReconnected);
        return () => {
            window.removeEventListener('ws-reconnected', handleReconnected);
            if (resyncTimerRef.current) {
                clearTimeout(resyncTimerRef.current);
            }
        };
    }, []);

    const clearCompleted = () => {
        setOperations(prev => {
            const result: Record<string, OperationMessage> = {};
            for (const key in prev) {
                const op = prev[key];
                if (op.opStatus !== 'completed' && op.opStatus !== 'error' && op.opStatus !== 'aborted') {
                    result[key] = op;
                }
            }
            return result;
        });
    };

    const dismissOperation = (opId: string) => {
        setOperations(prev => {
            return Object.fromEntries(
                Object.entries(prev).filter(([key]) => key !== opId)
            );
        });
    };

    const addOrUpdateOperation = (msg: OperationMessage) => {
        if (msg.opId) {
            setOperations(prev => ({
                ...prev,
                [msg.opId]: msg
            }));
        }
    };

    return (
        <OperationProgressContext value={{ operations, clearCompleted, dismissOperation, addOrUpdateOperation }}>
            {children}
        </OperationProgressContext>
    );
}

export function useOperationProgress() {
    const context = use(OperationProgressContext);
    if (!context) {
        throw new Error('useOperationProgress must be used within an OperationProgressProvider');
    }
    return context;
}
