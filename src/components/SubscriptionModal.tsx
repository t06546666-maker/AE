import { SubscriptionCatalog } from './SubscriptionCatalog';
import { uiText } from '../uiText';
import { X } from 'lucide-react';
import type { Merchant } from '../types';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api';

interface SubscriptionModalProps {
  merchant: Merchant;
  isPuc?: boolean;
  onClose: () => void;
  onUpdate: () => void;
}

export function SubscriptionModal({ merchant, onClose, isPuc = false }: SubscriptionModalProps) {
  const pucAccess = useQuery({ queryKey: ['puc-config', merchant.id], enabled: !isPuc, queryFn: ({ signal }) => apiFetch<{ eligible: boolean }>('/api/merchant/puc/config', { signal }) });
  return <div className="modal-backdrop ae-subscription-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal ae-subscription-modal" role="dialog" aria-modal="true" aria-labelledby="subscription-title">
      <button type="button" className="icon-button modal-close" aria-label={uiText("Close subscription")} onClick={onClose}><X /></button>
      <SubscriptionCatalog puc={isPuc || Boolean(pucAccess.data?.eligible)} onDone={onClose}/>
    </section>
  </div>;
}
