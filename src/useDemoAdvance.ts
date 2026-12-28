import { useEffect } from 'react';
import { demoAdvance } from './api';

/**
 * Sample events play the other side of a booking: about 4 seconds after `reached` (when the current stage
 * was reached), ask the database to move it on. Counting from `reached` means a screen opened again later
 * carries on where it stopped. The server needs 3 seconds; if this clock runs ahead it says "too soon", so retry.
 */
export function useDemoAdvance(bookingId: string, reached: number, due: boolean) {
  useEffect(() => {
    if (!due) return;
    let timer: ReturnType<typeof setTimeout>;
    let tries = 0;
    const go = () => demoAdvance(bookingId).catch(() => { if (++tries < 4) timer = setTimeout(go, 2000); });
    timer = setTimeout(go, Math.min(4000, Math.max(500, reached + 4000 - Date.now())));
    return () => clearTimeout(timer);
  }, [bookingId, reached, due]);
}
