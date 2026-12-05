import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarClock, ChevronRight, MapPin, Store } from 'lucide-react';
import { apiFetch } from '../api';
import { uiText } from '../uiText';
import {MerchantTradingTimes} from '../components/MerchantTimeRanges';
import { isSalonCategory } from '../salonUtils';
import { useTranslation } from 'react-i18next';
import { ErrorState, LoadingState, PageHeader } from '../components/Common';
import type { UserProfile } from '../types';

type Business = { name: string; merchant_code?: string; email?: string; phone?: string; address?: string; image_url?: string; images?: string[]; opening_time?: string; closing_time?: string; created_at?: string; latitude?: number; longitude?: number; merchant_categories?: { name?: string }; settings?: { delivery_enabled: boolean; open_24_hours: boolean; chat_enabled: boolean }; };
const shopTime = (value?: string) => {
  if (!value) return uiText('Not provided');
  const [hour, minute] = value.split(':').map(Number);
  return Number.isFinite(hour) && Number.isFinite(minute) ? `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${uiText(hour >= 12 ? 'PM' : 'AM')}` : value;
};
export function MerchantProfile({ user }: { user: UserProfile }) {
  useTranslation();
  const profile = useQuery({ queryKey: ['merchant-profile', user.merchant_id], queryFn: ({ signal }) => apiFetch<{ data: Business }>('/api/merchant-profile', { signal }), enabled: !!user.merchant_id });
  if (!user.merchant_id) return <section className="panel"><p>{uiText('No merchant account is linked to this login.')}</p><Link to="/more">{uiText('Back to More')}</Link></section>;
  if (profile.isPending) return <LoadingState />;
  if (profile.isError) return <ErrorState error={profile.error} retry={() => void profile.refetch()} />;
  const shop = profile.data.data;
  const isSalonShop = isSalonCategory(shop.merchant_categories?.name);
  const settings = shop.settings || { delivery_enabled: false, open_24_hours: false, chat_enabled: true };
  const details = [['Store name', shop.name], ['Merchant code', shop.merchant_code], ['Category', shop.merchant_categories?.name], ['Account holder', user.full_name], ['Email', shop.email || user.email], ['Phone number', shop.phone], ['Address', shop.address], ['Opening time', shopTime(shop.opening_time)], ['Closing time', shopTime(shop.closing_time)]];
  const photos = [...new Set([shop.image_url, ...(shop.images || [])].filter((value): value is string => !!value))];
  return <div className="merchant-profile" style={{ maxWidth: 850, margin: 'auto', paddingBottom: 90 }}>
    <Link to="/more" className="button secondary"><ArrowLeft size={17} />{uiText('Back to More')}</Link>
    <PageHeader title={uiText('Merchant Profile')} subtitle={uiText('Your business and account details')} />
    {isSalonShop && (
      <section className="panel" style={{ background: 'linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%)', border: '1.5px solid #a7f3d0', borderRadius: '20px', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#059669', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <CalendarClock size={26} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#064e3b' }}>
                {uiText('Salon Slot & Booking Manager')}
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#065f46' }}>
                {uiText('Manage services, intervals, breaks, and live chair bookings for your salon.')}
              </p>
            </div>
          </div>
          <Link
            to="/salon-bookings"
            className="button primary"
            style={{ background: '#059669', borderColor: '#059669', display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 800 }}
          >
            <span>{uiText('Open Slot Board')}</span>
            <ChevronRight size={16} />
          </Link>
        </div>
      </section>
    )}
    <section className="panel">
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 20 }}><span className="mobile-transaction-avatar blue"><Store size={28} /></span><div><h2 style={{ margin: 0 }}>{shop.name}</h2><p>{shop.merchant_categories?.name || uiText('Merchant')}</p></div></div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 18 }}>{details.map(([label, value]) => <div key={label} style={{ padding: 14, background: 'var(--surface-alt)', borderRadius: 12 }}><dt style={{ fontSize: 13, marginBottom: 7 }}>{uiText(label)}</dt><dd style={{ margin: 0, fontWeight: 600, overflowWrap: 'anywhere' }}>{value || uiText('Not provided')}</dd>{label === 'Phone number' && <Link to="/shop-checkout" className="button secondary" style={{marginTop:10}}>{uiText('My QR')}</Link>}</div>)}</dl>
      {shop.latitude != null && shop.longitude != null && <a className="button secondary" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${shop.latitude},${shop.longitude}`}><MapPin size={17} />{uiText('View shop on map')}</a>}
      <p style={{ marginTop: 20 }}>{uiText('Contact admin to update your business details.')}</p>
    </section>
    <MerchantTradingTimes merchantId={user.merchant_id} role="merchant"/>
    <section className="panel merchant-operating-settings">
      <h2>{uiText('Operating settings')}</h2>
      <p>{uiText('These settings are managed by Admin or your assigned Field Manager.')}</p>
      {[[uiText('Merchant delivery'), settings.delivery_enabled], [uiText('Open 24 hours'), settings.open_24_hours], [uiText('Product-list chat'), settings.chat_enabled]].map(([label, enabled]) => <div className="setting-toggle" key={String(label)}><span><strong>{label}</strong><small>{enabled ? uiText('Enabled') : uiText('Disabled')}</small></span></div>)}
      <p className="admin-directory-note">{uiText('Contact Admin or your Field Manager if this needs to be changed.')}</p>
    </section>
    {photos.length > 0 && <section className="panel"><h2>{uiText('Shop photos')}</h2><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 12 }}>{photos.map(photo => <img key={photo} src={photo} alt={shop.name} loading="lazy" style={{ width: '100%', height: 180, objectFit: 'cover', borderRadius: 14 }} />)}</div></section>}
  </div>;
}
