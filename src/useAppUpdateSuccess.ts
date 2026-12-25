import {useEffect} from 'react';
import {Capacitor, registerPlugin} from '@capacitor/core';
import {useToast} from './toast';
import {deliverAppUpdateSuccess} from './appUpdateSuccess';
const nativeUpdate = registerPlugin<{getPendingUpdate():Promise<{pending:boolean;build:string}>;acknowledgeUpdate(options:{build:string}):Promise<void>}>('AppUpdateStatus');
const shown = new Set<string>();
export function useAppUpdateSuccess(ready:boolean) {
  const {showToast} = useToast();
  useEffect(() => {
    if (!ready || Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('AppUpdateStatus')) return;
    let active = true, busy = false;
    const attempt = async () => {
      if (!active || busy || document.hidden) return;
      busy = true;
      try { await deliverAppUpdateSuccess({read:()=>nativeUpdate.getPendingUpdate(),acknowledge:build=>nativeUpdate.acknowledgeUpdate({build}),isActive:()=>active&&!document.hidden,show:message=>showToast(message,'success')},shown); }
      finally { busy = false; }
    };
    const visible = () => { if (!document.hidden) void attempt(); };
    document.addEventListener('visibilitychange',visible);
    void attempt();
    return () => { active = false; document.removeEventListener('visibilitychange',visible); };
  },[ready,showToast]);
}
