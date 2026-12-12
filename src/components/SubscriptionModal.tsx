import { PucSubscriptionPlan } from './PucDynamicSubscriptionPlan';
import { SubscriptionCatalog } from './SubscriptionCatalog';
import { uiText } from '../uiText';
import { X, Sparkles } from 'lucide-react';
import type { Merchant } from '../types';

interface SubscriptionModalProps {
  merchant: Merchant;
  isPuc?: boolean;
  onClose: () => void;
  onUpdate: () => void;
}

export function SubscriptionModal({ onClose, isPuc = false }: SubscriptionModalProps) {
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal" role="dialog" aria-modal="true" aria-labelledby="subscription-title" style={{ maxHeight: '85dvh', overflowY: 'auto', width: 'min(540px, calc(100vw - 24px))' }}>
      <button type="button" className="icon-button modal-close" aria-label={uiText("Close subscription")} onClick={onClose}><X /></button>
      <Sparkles size={36} style={{ color: '#1875eb', marginBottom: 16 }} />
      <SubscriptionCatalog/>
      {isPuc && <details style={{ margin: '20px 0' }}><summary>PUC Automation AutoPay</summary><PucSubscriptionPlan/></details>}
      <button type="button" className="button primary" onClick={onClose}>{uiText("Got it")}</button>
    </section>
  </div>;
}
