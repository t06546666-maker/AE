type UpdateNoticePort = {
  read: () => Promise<unknown>;
  acknowledge: (build: string) => Promise<unknown>;
  isActive: () => boolean;
  show: (message: string) => void;
};
/** Acknowledgement is persisted by Android only after the UI requests the notice. */
export async function deliverAppUpdateSuccess(port: UpdateNoticePort, shown: Set<string>): Promise<boolean> {
  try {
    const status = await port.read();
    if (!status || typeof status !== 'object') return false;
    const value = status as {pending?: unknown; build?: unknown};
    if (value.pending !== true || !['string', 'number'].includes(typeof value.build)) return false;
    const build = Number(value.build);
    if (!Number.isSafeInteger(build) || build < 1 || build > 2100000000 || !port.isActive()) return false;
    const key = String(build);
    if (shown.has(key)) return false;
    shown.add(key);
    port.show('AE updated successfully');
    // A native storage failure must not interrupt the app or repeat in this session.
    await port.acknowledge(key).catch(() => {});
    return true;
  } catch { return false; }
}
