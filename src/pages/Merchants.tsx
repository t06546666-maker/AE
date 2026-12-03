import { uiText } from '../uiText';
import {PrivatePucTest} from '../components/PrivatePucTest';
import {MerchantTimeRanges,emptyTradingTimes,type TradingTimes} from '../components/MerchantTimeRanges';
import { TimeInput } from '../components/TimeInput';
import { formatClockTime, optimizeImageForUpload } from '../utils';
import { useDeferredValue, useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Copy, Download, Eye, KeyRound, Plus, Search, Trash2, X, MapPinned, Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiFetch, queryString } from '../api';
import { EmptyState, ErrorState, ExportModal, LoadingState, PageHeader, PaginationBar } from '../components/Common';
import type { Merchant, MerchantSummaryResponse, Pagination, MerchantCategory } from '../types';
import { formatDate, formatPoints } from '../utils';
import { useToast } from '../toast';
import { AllocateMerchantPoints } from '../components/MerchantPointBalance';
import { useMerchantRoutes, routeLabel } from '../merchantRoutes';
import { LiveCamera } from '../components/LiveCamera';
import '../admin-directory.css';

function DeletedMerchants({search}:{search:string}) {
 const [page,setPage]=useState(1);
 useEffect(()=>setPage(1),[search]);
 const rows=useQuery({queryKey:['deleted-merchants',page,search],queryFn:({signal})=>apiFetch<{merchants:{id:string;name:string;merchant_code:string;email:string;phone:string;address:string|null;deleted_at:string}[];pagination:Pagination}>(`/api/admin/deleted-merchants?${queryString({page,search})}`,{signal})});
 if(rows.isPending)return <LoadingState label="Loading deleted merchants"/>;
 if(rows.isError)return <ErrorState error={rows.error} retry={()=>rows.refetch()}/>;
 return <section className="table-panel"><h2>Deleted Merchants</h2><div className="table-scroll"><table><thead><tr><th>Shop</th><th>Merchant ID</th><th>Contact</th><th>Address</th><th>Deleted on</th></tr></thead><tbody>{rows.data.merchants.map(row=><tr key={row.id}><td><strong>{row.name}</strong></td><td>{row.merchant_code}</td><td>{row.phone}<br/>{row.email}</td><td>{row.address||'—'}</td><td>{formatDate(row.deleted_at)}</td></tr>)}</tbody></table></div>{!rows.data.merchants.length&&<EmptyState>No deleted merchants found.</EmptyState>}<PaginationBar pagination={rows.data.pagination} onPage={setPage}/></section>;
}

interface CredentialResult {
  merchantCode: string;
  loginEmail: string;
  temporaryPassword: string;
  whatsapp: { sent: boolean; status: string; error: string | null };
}

interface CreateMerchantResponse {
  merchant: Merchant;
  temporaryPassword: string;
  whatsapp: CredentialResult['whatsapp'];
  welcomeBonusPoints?: number;
  welcomeBonusError?: string | null;
}

export function Merchants({onboardingOnly=false}:{onboardingOnly?:boolean}) {

  const {routes:dynamicRoutes}=useMerchantRoutes();
  const [showOnboarding, setShowOnboarding] = useState(onboardingOnly);
  const [allocation, setAllocation] = useState<Merchant | null>(null);
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [deletedView,setDeletedView]=useState(false);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [address, setAddress] = useState('');
  const [onboardStep, setOnboardStep] = useState(0);
  const [merchantRoute, setMerchantRoute] = useState('');
  const [openingTime, setOpeningTime] = useState(''); const [closingTime, setClosingTime] = useState('');
  const [tradingTimes,setTradingTimes]=useState<TradingTimes>(emptyTradingTimes);
  const [shopImages, setShopImages] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const [locationMessage, setLocationMessage] = useState('');
  const [mapSearch, setMapSearch] = useState('');
  const [exportFormat, setExportFormat] = useState<'xlsx' | 'pdf' | null>(null);
  const [credentials, setCredentials] = useState<CredentialResult | null>(null);
  const deferredSearch = useDeferredValue(search.trim());
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  useEffect(() => setPage(1), [deferredSearch]);

  async function uploadShopPhoto(file?: File) {
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 20 * 1024 * 1024) {
      showToast('Choose a JPG or PNG image under 20 MB.', 'error'); return;
    }
    setUploadingPhoto(true);
    try {
      const optimized = await optimizeImageForUpload(file, 1600, 0.85);
      const body = new FormData(); body.append('image', optimized);
      const result = await apiFetch<{ url: string }>('/api/field/upload-image', { method: 'POST', body });
      setShopImages(previous => [...previous, result.url]);
    } catch (error) { showToast((error as Error).message, 'error'); }
    finally { setUploadingPhoto(false); }
  }

  function generateCredentials() {
    const random = crypto.randomUUID().replaceAll('-', '');
    setEmail(`store${random.slice(0, 10)}@ae-rewards.com`);
    setPassword(`Ae@${random.slice(10, 22)}9`);
  }


  const categoriesQuery = useQuery({
    queryKey: ['merchant-categories'],
    queryFn: ({ signal }) => apiFetch<{ categories: MerchantCategory[] }>('/api/merchant-categories', { signal }),
  });
  const merchants = useQuery({
    queryKey: ['merchants', page, deferredSearch],
    queryFn: ({ signal }) => apiFetch<{ merchants: Merchant[]; pagination: Pagination }>(`/api/merchants?${queryString({
      page,
      pageSize: 20,
      search: deferredSearch,
    })}`, { signal }),
    placeholderData: (previous) => previous,
  });

  const create = useMutation({
    mutationFn: () => apiFetch<CreateMerchantResponse>('/api/merchants', {
      method: 'POST',
      body: JSON.stringify({ trading_times:tradingTimes, images: shopImages, image_url: shopImages[0], route_name: merchantRoute || undefined, opening_time: openingTime || undefined, closing_time: closingTime || undefined, name: name.trim(), email: email.trim(), phone: `+91${phone.trim()}`, password, category_id: categoryId === '__other__' ? "__other__" : (categoryId || undefined), new_category_name: categoryId === '__other__' ? customCategory.trim() : undefined, address: address.trim() || undefined, latitude: latitude || undefined, longitude: longitude || undefined }),
    }),
    onSuccess(data) {
      setCredentials({
        merchantCode: data.merchant.merchantCode,
        loginEmail: data.merchant.email,
        temporaryPassword: data.temporaryPassword,
        whatsapp: data.whatsapp,
      });
      setName('');
      setMerchantRoute('');
      setOpeningTime(''); setClosingTime(''); setTradingTimes(emptyTradingTimes());
      setShopImages([]); setOnboardStep(0);
      setEmail('');
      setPhone('');
      setPassword('');
      setAddress(''); setLatitude(''); setLongitude(''); setCategoryId(''); setCustomCategory('');
      void queryClient.invalidateQueries({ queryKey: ['merchant-categories'] });
      const setupWarnings = [data.welcomeBonusError].filter(Boolean).join(' ');
      showToast(setupWarnings || t('merchants.created'), setupWarnings ? 'error' : undefined);
      void queryClient.invalidateQueries({ queryKey: ['merchants'] });
    },
    onError(error) { showToast(error.message, 'error'); },
  });

  const reset = useMutation({
    mutationFn: (merchant: Merchant) => apiFetch<CredentialResult>(
      `/api/merchants/${encodeURIComponent(merchant.id)}/reset-password`,
      { method: 'POST' },
    ),
    onSuccess(data) {
      setCredentials(data);
      showToast(t('merchants.resetDone'));
      void queryClient.invalidateQueries({ queryKey: ['merchants'] });
    },
    onError(error) { showToast(error.message, 'error'); },
  });

  const remove = useMutation({
    retry: false,
    mutationFn: (merchant: Merchant) => apiFetch<{ cleanupPending?: boolean }>(
      `/api/admin/merchants/${encodeURIComponent(merchant.id)}/archive`,
      { method: 'POST', body: JSON.stringify({confirmation:'DELETE'}) },
    ),
    onSuccess(data) {
      showToast('Merchant moved to Deleted Merchants. Customer and transaction history is preserved.');
      void data;
      void queryClient.invalidateQueries({ queryKey: ['deleted-merchants'] });
      void queryClient.invalidateQueries({ queryKey: ['merchants'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError(error) { showToast(error.message, 'error'); },
  });

  const syncPhones = useMutation({retry:false,mutationFn:async()=>{
    let after:string|undefined;let logins=0,registered=0,needs=0,disabled=0;let previous='';
    do {
      const result=await apiFetch<{logins:number;registered:number;needsPhoneRegistration:number;disabled:number;hasMore:boolean;nextCursor:string|null}>('/api/admin/merchant-push-sync',{method:'POST',body:JSON.stringify({after})});
      logins+=result.logins;registered+=result.registered;needs+=result.needsPhoneRegistration;disabled+=result.disabled;
      if(!result.hasMore)break;
      if(!result.nextCursor||result.nextCursor===previous)throw new Error('Sync paused. Please retry.');
      previous=result.nextCursor;after=result.nextCursor;
    }while(true);
    return {logins,registered,needs,disabled};
  },onSuccess:r=>showToast(`${r.logins} merchant logins checked. ${r.registered} phone registrations synced; ${r.needs} still need phone registration; ${r.disabled} have notifications disabled.`),onError:e=>showToast(e.message,'error')});

  function submit(event: FormEvent) {
    event.preventDefault();
    if (onboardStep >= 2 && !shopImages.length) { showToast('Add at least one shop photo.', 'error'); return; }
    if (onboardStep < 3) { setOnboardStep(onboardStep + 1); return; }
    create.mutate();
  }

  useEffect(() => {
    if (!mapPickerOpen || !pickerRef.current) return;
    const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
    if (!key) { pickerRef.current.textContent = 'Map key is not available in this deployment.'; return; }
    const start = () => {
      const google = (window as any).google;
      if (!google?.maps || !pickerRef.current) { if (pickerRef.current) pickerRef.current.textContent = 'Google Maps did not initialize. Enable Maps JavaScript API for this key.'; return; }
      const map = new google.maps.Map(pickerRef.current, { center: { lat: Number(latitude) || 10, lng: Number(longitude) || 76.3 }, zoom: 12 });
      mapRef.current = map;
      const placePin = (position: any) => {
        setLatitude(position.lat().toFixed(6));
        setLongitude(position.lng().toFixed(6));
        markerRef.current?.setMap(null);
        markerRef.current = new google.maps.Marker({ map, position, draggable: true, title: 'Merchant location' });
        markerRef.current.addListener('dragend', (dragEvent: any) => { if (dragEvent.latLng) placePin(dragEvent.latLng); });
      };
      map.addListener('click', (event: any) => { if (event.latLng) placePin(event.latLng); });
    };
    if ((window as any).google?.maps) start();
    else {
      const callbackName = `aeMapsReady_${Date.now()}`;
      (window as any)[callbackName] = start;
      const script = document.createElement('script');
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&callback=${callbackName}`;
      script.async = true;
      script.onerror = () => { if (pickerRef.current) pickerRef.current.textContent = 'Google Maps could not load. Check API enablement, billing, and domain restrictions.'; };
      document.head.appendChild(script);
      window.setTimeout(() => { if (pickerRef.current && !(window as any).google?.maps) pickerRef.current.textContent = 'Google Maps is still loading or blocked. Check the browser console and API key restrictions.'; }, 8000);
    }
  }, [mapPickerOpen]);

  function deleteMerchant(merchant: Merchant) {
    if (window.confirm(`Move ${merchant.name} to Deleted Merchants?\n\nThe shop and its offers will disappear from customers and its login will be blocked. Only Admin can see the deleted merchant details. Customers, balances and transaction history will be kept.`)) {
      remove.mutate(merchant);
    }
  }

  function resetMerchant(merchant: Merchant) {
    if (window.confirm(`${t('merchants.resetConfirm')}\n\n${merchant.name} · ${merchant.merchantCode}`)) {
      reset.mutate(merchant);
    }
  }

  return (
    <div className={`admin-directory-page ${onboardingOnly?'admin-onboarding-only':''}`}>
      <PageHeader title={onboardingOnly?uiText('Add merchant'):t('merchants.title')} subtitle={onboardingOnly?t('merchants.createSecure'):uiText('Stores and linked customers across your network')} actions={onboardingOnly?<Link className="button secondary" to="/merchants">{uiText('Back to merchants')}</Link>:<><button type="button" className="button secondary" onClick={() => setExportFormat('xlsx')}><Download size={16} />{t('dashboard.excel')}</button><button type="button" className="button secondary" onClick={() => setExportFormat('pdf')}><Download size={16} />{t('dashboard.pdf')}</button><button type="button" className="button secondary" disabled={syncPhones.isPending} onClick={()=>syncPhones.mutate()}>{uiText(syncPhones.isPending?"Syncing phone registrations…":"Sync phone registrations")}</button><button type="button" className="button primary" aria-expanded={showOnboarding} onClick={()=>setShowOnboarding(!showOnboarding)}><Plus size={16}/>{uiText(showOnboarding?'Close onboarding':'Add merchant')}</button></>} />
      <div className="admin-directory-metrics"><article><span>{uiText('Matching merchants')}</span><strong>{merchants.isPending?'…':merchants.isError?'—':merchants.data?.pagination.total.toLocaleString('en-IN')}</strong></article><article><span>{uiText('Categories')}</span><strong>{categoriesQuery.isPending?'…':categoriesQuery.isError?'—':categoriesQuery.data?.categories.length}</strong></article><article><span>{uiText('Showing on this page')}</span><strong>{merchants.isPending?'…':merchants.isError?'—':merchants.data?.merchants.length}</strong></article></div>
      {!onboardingOnly&&<PrivatePucTest/>}
      {(onboardingOnly || showOnboarding) && <form className="panel merchant-form" onSubmit={submit}>
        <div className="panel-heading">
          <div><h2>{t('merchants.add')}</h2><p>{t('merchants.createSecure')}</p></div>
          <Plus />
        </div>
        <nav aria-label={uiText("Onboarding steps")} className="attendance-actions">{['Business Details','Location','Photos','Review'].map((title,index) => <span key={title} aria-current={onboardStep === index ? 'step' : undefined} style={{ padding: 10, color: onboardStep === index ? '#0064ff' : '#64748b', fontWeight: 700 }}>{index + 1}. {title}</span>)}</nav><fieldset disabled={onboardStep !== 0} hidden={onboardStep !== 0} style={{ border: 0 }}><div className="four-column-form">
          <label>{t('merchants.storeName')}<input value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <label>{t('login.email')}<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>{t('merchants.phone')}<div className="phone-field"><span>+91</span><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" pattern="[6-9][0-9]{9}" required /></div></label>
          <label>
            {t('merchants.tempPassword')}
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={72} pattern=".*[A-Z].*" title={uiText('Use at least 8 characters with an uppercase letter.')} required />
            <small>{t('merchants.passwordHelp')}</small>
          </label>
          
          <label>{uiText(" Category (Optional) ")}<select value={categoryId} onChange={(e) => { setCategoryId(e.target.value); if (e.target.value !== '__other__') setCustomCategory(''); }}>
              <option value="">{uiText("No Category")}</option>
              {categoriesQuery.data?.categories?.filter(c => c.name.trim().toLowerCase() !== 'other').map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
              <option value="__other__">{uiText("Other")}</option>
            </select>
            {categoryId === '__other__' && <input value={customCategory} onChange={(e) => setCustomCategory(e.target.value)} placeholder={uiText("Enter new category")} style={{ marginTop: '6px' }} required autoFocus />}
          </label>
          </div></fieldset><fieldset disabled={onboardStep !== 1} hidden={onboardStep !== 1} style={{ border: 0 }}><div className="four-column-form"><label>{uiText("Store address ")}<input value={address} onChange={(event) => setAddress(event.target.value)} placeholder={uiText("Street, city")} /></label>
          <label>{uiText("Merchant route")}<select value={merchantRoute} onChange={event => setMerchantRoute(event.target.value)}><option value="">{uiText("Select route")}</option>{dynamicRoutes.map(route => <option key={route} value={route}>{routeLabel(route)}</option>)}</select></label>
          <label>{uiText("Opening Time")}<TimeInput value={openingTime} required={!!closingTime} onChange={setOpeningTime} /></label><label>{uiText("Closing Time")}<TimeInput value={closingTime} required={!!openingTime} onChange={setClosingTime} /></label>
          <MerchantTimeRanges value={tradingTimes} onChange={setTradingTimes}/>
          <label>{uiText("Latitude ")}<input type="number" step="any" value={latitude} onChange={(event) => setLatitude(event.target.value)} placeholder="e.g. 9.9312" /></label>
          <label>{uiText("Longitude ")}<input type="number" step="any" value={longitude} onChange={(event) => setLongitude(event.target.value)} placeholder="e.g. 76.2673" /></label>
          </div><button type="button" className="button secondary" onClick={() => setMapPickerOpen(true)}>{uiText("Select location on map")}</button></fieldset><fieldset disabled={onboardStep !== 2} hidden={onboardStep !== 2} style={{ border: 0 }}><div className="four-column-form"><label>{uiText("Upload Photo (required)")}<input type="file" accept="image/jpeg,image/png" disabled={uploadingPhoto || create.isPending} onChange={event => { void uploadShopPhoto(event.target.files?.[0]); event.target.value = ''; }} /><small>{uiText("JPG or PNG, maximum 5 MB.")}</small></label><LiveCamera facing="environment" disabled={uploadingPhoto || create.isPending} label="Take Photo" onCapture={file => void uploadShopPhoto(file)} />
        </div>
        {shopImages.map((url, index) => <div key={url}><img src={url} alt={`Shop photo ${index + 1}`} style={{ width: 120, height: 80, objectFit: 'cover' }} /><button type="button" className="button secondary" onClick={() => setShopImages(images => images.filter((_, position) => position !== index))}>{uiText("Remove photo")}</button></div>)}
        </fieldset>{onboardStep === 3 && <div className="field-review"><h3>{uiText("Review merchant details")}</h3>{[['Shop name',name],['Email',email],['Phone',phone],['Category',categoryId === '__other__' ? customCategory : categoriesQuery.data?.categories.find(c => c.id === categoryId)?.name],['Address',address],['Route',routeLabel(merchantRoute)],['Opening time',formatClockTime(openingTime)],['Closing time',formatClockTime(closingTime)],['Location',`${latitude}, ${longitude}`]].map(([label,value]) => <p key={label}><strong>{uiText(label)}:</strong> {value || uiText("Not provided")}</p>)}{shopImages.map(url => <img key={url} src={url} alt={uiText("Shop photo review")} style={{ width: 120, borderRadius: 12 }} />)}</div>}{onboardStep === 0 && <button type="button" className="button secondary" onClick={generateCredentials}>{uiText("Generate login email & password")}</button>}{onboardStep > 0 && <button type="button" className="button secondary" onClick={() => setOnboardStep(onboardStep - 1)}>{uiText("Back")}</button>}
        <button className="button primary" disabled={create.isPending || uploadingPhoto}>
          <Plus size={16} />{create.isPending ? t('merchants.creating') : onboardStep < 3 ? uiText("Next") : t('merchants.add')}
        </button>
        <button type="button" className="button secondary" onClick={() => setMapPickerOpen(true)}><MapPinned size={16} />{uiText(" Select location on map")}</button>
      </form>}

      <div className="list-toolbar">
        {!onboardingOnly&&<div role="group" aria-label="Merchant list"><button className={`button ${!deletedView?'primary':'secondary'}`} aria-pressed={!deletedView} onClick={()=>setDeletedView(false)}>Active Merchants</button><button className={`button ${deletedView?'primary':'secondary'}`} aria-pressed={deletedView} onClick={()=>setDeletedView(true)}>Deleted Merchants</button></div>}
        <label className="search-field"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={uiText('Search merchants')} aria-label={t('common.search')} /></label>
      </div>

      {!onboardingOnly&&deletedView&&<DeletedMerchants search={deferredSearch}/>}
      {!onboardingOnly && !deletedView && (merchants.isPending ? <LoadingState label={t('common.loading')} /> : merchants.isError ? (
        <ErrorState error={merchants.error} retry={() => merchants.refetch()} />
      ) : (
        <section className="table-panel">
          <div className="table-scroll">
            <table>
              <thead><tr><th>{t('merchants.storeName')}</th><th>{uiText('Category')}</th><th>{uiText('Contact')}</th><th>{t('merchants.joined')}</th><th>{t('dashboard.orders')}</th><th>{t('merchants.actions')}</th></tr></thead>
              <tbody>
                {merchants.data?.merchants.map((merchant) => (
                  <tr key={merchant.id}>
                    <td>
                      <Link className="admin-merchant-name" to={`/merchants/${merchant.id}`}>
                        <span className="admin-directory-avatar">{merchant.name.slice(0,1)}</span>
                        <span>
                          <strong>{merchant.name}</strong>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                            <small>{merchant.merchantCode}</small>
                            {merchant.hasPushToken ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#15803d', background: '#dcfce7', padding: '1px 6px', borderRadius: '10px', fontSize: '10px', fontWeight: 700 }} title={uiText("Phone push notifications active")}>
                                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#16a34a' }} />
                                {uiText("Push Active")}
                              </span>
                            ) : (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#64748b', background: '#f1f5f9', padding: '1px 6px', borderRadius: '10px', fontSize: '10px', fontWeight: 600 }} title={uiText("Pending phone app open with notifications enabled")}>
                                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#94a3b8' }} />
                                {uiText("Pending App")}
                              </span>
                            )}
                          </span>
                        </span>
                      </Link>
                      {merchant.mustChangePassword ? <small className="table-note">{uiText('Password change required')}</small> : null}
                    </td>
                    <td>{merchant.category || <span className="text-gray-400">{uiText("None")}</span>}</td>
                    <td><span className="admin-contact-stack"><span>{merchant.email}</span><small>{merchant.phone}</small></span></td>
                    <td>{formatDate(merchant.joined)}</td>
                    <td>{merchant.orderCount ?? 0}</td>
                    <td>
                      <div className="table-actions">
                        <Link className="button secondary" to={`/merchants/${merchant.id}/dashboard`}>{uiText("Dashboard")}</Link><button className="button secondary" onClick={() => setAllocation(merchant)}>{uiText("Allocate points")}</button>
                        <Link className="icon-button" title={uiText("View merchant")} to={`/merchants/${merchant.id}`}><Eye /></Link>
                        <button className="icon-button" title={t('merchants.reset')} disabled={reset.isPending} onClick={() => resetMerchant(merchant)}><KeyRound /></button>
                        <button className="icon-button danger-icon" title={uiText("Delete merchant")} disabled={remove.isPending} onClick={() => deleteMerchant(merchant)}><Trash2 /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!merchants.data?.merchants.length ? <EmptyState>{uiText("No merchants found.")}</EmptyState> : null}
          <PaginationBar pagination={merchants.data?.pagination} onPage={setPage} />
        </section>
      ))}

      <CredentialsModal credentials={credentials} onClose={() => setCredentials(null)} />
      <ExportModal open={Boolean(exportFormat)} format={exportFormat || 'xlsx'} isAdmin defaultSection="merchants" fixedSection onClose={() => setExportFormat(null)} />
      {allocation && <AllocateMerchantPoints merchantId={allocation.id} name={allocation.name} onClose={() => setAllocation(null)}/>}
      {mapPickerOpen ? <div className="modal-backdrop" onClick={() => setMapPickerOpen(false)}><div className="modal" onClick={(event) => event.stopPropagation()}><button type="button" className="icon-button modal-close" onClick={() => setMapPickerOpen(false)}><X /></button><h2>{uiText("Select merchant location")}</h2><p>{uiText("Search for a place or click the exact location.")}</p><div style={{ display: 'flex', gap: 8, marginBottom: 10 }}><input value={mapSearch} onChange={event => setMapSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); (event.currentTarget.nextElementSibling as HTMLButtonElement)?.click(); } }} placeholder={uiText("Search address or place")} style={{ flex: 1 }} /><button type="button" className="button secondary" onClick={() => { const google = (window as any).google; if (!mapSearch.trim() || !google?.maps || !mapRef.current) return; setLocationMessage('Searching...'); new google.maps.Geocoder().geocode({ address: mapSearch.trim() }, (results: any[], status: string) => { const point = results?.[0]?.geometry?.location; if (status !== 'OK' || !point) { setLocationMessage('Place not found. Try a more specific address.'); return; } const position = { lat: point.lat(), lng: point.lng() }; setLatitude(position.lat.toFixed(6)); setLongitude(position.lng.toFixed(6)); mapRef.current.setCenter(position); mapRef.current.setZoom(16); markerRef.current?.setMap(null); markerRef.current = new google.maps.Marker({ map: mapRef.current, position, title: results[0].formatted_address }); setLocationMessage('Location selected.'); }); }}>{uiText("Search")}</button></div><div ref={pickerRef} style={{ height: 360, borderRadius: 12, overflow: 'hidden' }} /><div className="form-actions"><button type="button" className="button secondary" onClick={() => { setLocationMessage(''); if (!navigator.geolocation) { setLocationMessage('Location is not supported by this browser.'); return; } setLocationMessage('Finding your location...'); navigator.geolocation.getCurrentPosition(({ coords }) => { const lat = coords.latitude.toFixed(6); const lng = coords.longitude.toFixed(6); setLatitude(lat); setLongitude(lng); const position = { lat: coords.latitude, lng: coords.longitude }; mapRef.current?.setCenter(position); mapRef.current?.setZoom(16); const google = (window as any).google; if (google?.maps && mapRef.current) { markerRef.current?.setMap(null); markerRef.current = new google.maps.Marker({ map: mapRef.current, position, title: 'Your current location' }); } setLocationMessage('Current location selected.'); }, () => setLocationMessage('Unable to get your location. Allow location access and try again.'), { enableHighAccuracy: true, timeout: 10000 }); }}>{uiText("Use my current location")}</button><button type="button" className="button primary" onClick={() => setMapPickerOpen(false)}>{uiText("Use this location")}</button></div>{locationMessage ? <p style={{ marginTop: 8, fontSize: 12, color: '#64748b' }}>{locationMessage}</p> : null}</div></div> : null}
    </div>
  );
}

export function MerchantProfile() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [exportFormat, setExportFormat] = useState<'xlsx' | 'pdf' | null>(null);
  const [credentials, setCredentials] = useState<CredentialResult | null>(null);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', email: '', phone: '', address: '', latitude: '', longitude: '', opening_time: '', closing_time: '' });
  const summary = useQuery({
    queryKey: ['merchant-summary', id],
    queryFn: ({ signal }) => apiFetch<MerchantSummaryResponse>(`/api/merchants/${encodeURIComponent(id)}/summary`, { signal }),
    enabled: Boolean(id),
  });
  const entitlements = useQuery({ queryKey: ['merchant-entitlements', id], queryFn: () => apiFetch<any>(`/api/merchants/${encodeURIComponent(id)}/entitlements`), enabled: Boolean(id) });
  const [entitlementForm, setEntitlementForm] = useState<any>(null);
  useEffect(() => { if (entitlements.data?.data) setEntitlementForm(entitlements.data.data); }, [entitlements.data]);
  const saveEntitlements = useMutation({ mutationFn: () => apiFetch(`/api/merchants/${encodeURIComponent(id)}/entitlements`, { method: 'PATCH', body: JSON.stringify(entitlementForm) }), onSuccess: () => { void entitlements.refetch(); showToast('Merchant plan and feature access updated.'); }, onError: error => showToast(error.message, 'error') });
  const reset = useMutation({
    mutationFn: () => apiFetch<CredentialResult>(`/api/merchants/${encodeURIComponent(id)}/reset-password`, { method: 'POST' }),
    onSuccess(data) { setCredentials(data); showToast(t('merchants.resetDone')); },
    onError(error) { showToast(error.message, 'error'); },
  });
  const update = useMutation({ mutationFn: () => apiFetch(`/api/merchants/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(editForm) }), onSuccess: () => { setEditing(false); void summary.refetch(); showToast('Merchant details updated.'); }, onError: error => showToast(error.message, 'error') });

  if (summary.isPending) return <LoadingState label="Loading merchant profile" />;
  if (summary.isError) return <ErrorState error={summary.error} retry={() => summary.refetch()} />;
  const data = summary.data!;
  const stats = data.summary;

  return (
    <>
      <PageHeader
        title={data.merchant.name}
        subtitle={`${data.merchant.merchantCode} · ${data.merchant.email} · ${data.merchant.phone} · ${t('merchants.joined')} ${formatDate(data.merchant.joined)}`}
        actions={(
          <>
            <button className="button secondary" onClick={() => {
              if (window.confirm(t('merchants.resetConfirm'))) reset.mutate();
            }}><KeyRound size={16} />{t('merchants.reset')}</button>
            <button className="button primary" onClick={() => { setEditForm({ name: data.merchant.name || '', email: data.merchant.email || '', phone: data.merchant.phone || '', address: data.merchant.address || '', latitude: data.merchant.latitude?.toString() || '', longitude: data.merchant.longitude?.toString() || '', opening_time: (data.merchant.opening_time || '').slice(0,5), closing_time: (data.merchant.closing_time || '').slice(0,5) }); setEditing(true); }}><Pencil size={16} />{uiText("Edit merchant")}</button>
            <button className="button secondary" onClick={() => setExportFormat('xlsx')}><Download size={16} />{uiText("Excel")}</button>
            <button className="button secondary" onClick={() => setExportFormat('pdf')}><Download size={16} />{uiText("PDF")}</button>
            <button className="button secondary" onClick={() => navigate('/merchants')}><ArrowLeft size={16} />{uiText("Back")}</button>
          </>
        )}
      />
      <div className="metric-grid merchant-metrics">
        <article className="metric-card violet"><div><span>{uiText("Total orders")}</span><strong>{stats.totalOrders}</strong><small>{uiText("All time")}</small></div></article>
        <article className="metric-card blue"><div><span>{uiText("Points issued")}</span><strong>{formatPoints(stats.pointsIssued)}</strong><small>{uiText("From orders")}</small></div></article>
        <article className="metric-card pink"><div><span>{uiText("Customers")}</span><strong>{stats.totalCustomers}</strong><small>{uiText("Linked to this merchant")}</small></div></article>
        <article className="metric-card green"><div><span>{uiText("Retention")}</span><strong>{stats.retainedCustomers}</strong><small>{stats.retentionRate}{uiText("% retained")}</small></div></article>
      </div>
      {entitlementForm ? <section className="panel merchant-entitlements"><div className="panel-heading"><div><h2>{uiText("Subscription & feature access")}</h2><p>{uiText("Admin controls what this merchant can use.")}</p></div><span className="tag violet">{uiText("Admin controlled")}</span></div><div className="form-grid"><label>{uiText("Plan")}<select value={entitlementForm.plan} onChange={e => setEntitlementForm({ ...entitlementForm, plan: e.target.value })}><option value="free">{uiText("Free")}</option><option value="basic">{uiText("Basic")}</option><option value="premium">{uiText("Premium")}</option><option value="enterprise">{uiText("Enterprise")}</option></select></label><label>{uiText("Expiry date")}<input type="date" value={entitlementForm.expiresAt ? entitlementForm.expiresAt.slice(0, 10) : ''} onChange={e => setEntitlementForm({ ...entitlementForm, expiresAt: e.target.value || null })} /></label><label>{uiText("Customer limit")}<input type="number" min="0" value={entitlementForm.limits.customers} onChange={e => setEntitlementForm({ ...entitlementForm, limits: { ...entitlementForm.limits, customers: Number(e.target.value) } })} /></label><label>{uiText("Offer limit")}<input type="number" min="0" value={entitlementForm.limits.offers} onChange={e => setEntitlementForm({ ...entitlementForm, limits: { ...entitlementForm.limits, offers: Number(e.target.value) } })} /></label></div><label className="checkbox-row"><input type="checkbox" checked={entitlementForm.paid} onChange={e => setEntitlementForm({ ...entitlementForm, paid: e.target.checked })} />{uiText(" Paid subscription active")}</label><div className="merchant-feature-grid">{Object.entries(entitlementForm.features).map(([key, enabled]) => <label className="checkbox-row" key={key}><input type="checkbox" checked={Boolean(enabled)} onChange={e => setEntitlementForm({ ...entitlementForm, features: { ...entitlementForm.features, [key]: e.target.checked } })} /> {key === 'crm' ? uiText("CRM & customer management") : key[0].toUpperCase() + key.slice(1)}</label>)}</div><button className="button primary" disabled={saveEntitlements.isPending} onClick={() => saveEntitlements.mutate()}>{saveEntitlements.isPending ? uiText("Saving…") : uiText("Save subscription & features")}</button></section> : null}
      <section className="panel">
        <div className="panel-heading"><div><h2>{uiText("Merchant customers")}</h2><p>{uiText("Orders, points, and retention for this store only.")}</p></div></div>
        <div className="profile-customer-list">
          {data.customers.map((customer) => (
            <div className="profile-customer" key={customer.databaseId}>
              <div><strong>{customer.name}</strong><small>{customer.id} · {formatPhoneSafe(customer.phone)}</small></div>
              <span><small>{uiText("Orders")}</small><strong>{customer.orderCount || 0}</strong></span>
              <span><small>{uiText("Balance")}</small><strong className="points-text">{formatPoints(customer.rewardPoints)}{uiText(" pts")}</strong></span>
              <span className={`tag ${customer.isRetained ? 'success' : 'info'}`}>{customer.isRetained ? uiText("Returning") : uiText("New")}</span>
            </div>
          ))}
        </div>
        {!data.customers.length ? <EmptyState>{uiText("No customers linked to this merchant.")}</EmptyState> : null}
      </section>
      <ExportModal open={Boolean(exportFormat)} format={exportFormat || 'xlsx'} merchantId={id} isAdmin onClose={() => setExportFormat(null)} />
      <CredentialsModal credentials={credentials} onClose={() => setCredentials(null)} />
      {editing ? <div className="modal-backdrop" onClick={() => setEditing(false)}><form className="modal" onClick={event => event.stopPropagation()} onSubmit={event => { event.preventDefault(); update.mutate(); }}><button type="button" className="icon-button modal-close" onClick={() => setEditing(false)}><X /></button><h2>{uiText("Edit merchant details")}</h2><div className="form-grid"><label>{uiText("Business name")}<input value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} required /></label><label>{uiText("Email")}<input type="email" value={editForm.email} onChange={e => setEditForm({ ...editForm, email: e.target.value })} required /></label><label>{uiText("Phone")}<input value={editForm.phone} onChange={e => setEditForm({ ...editForm, phone: e.target.value })} required /></label><label>{uiText("Address")}<input value={editForm.address} onChange={e => setEditForm({ ...editForm, address: e.target.value })} /></label><label>{uiText("Latitude")}<input value={editForm.latitude} onChange={e => setEditForm({ ...editForm, latitude: e.target.value })} /></label><label>{uiText("Longitude")}<input value={editForm.longitude} onChange={e => setEditForm({ ...editForm, longitude: e.target.value })} /></label><label>{uiText("Opening time")}<input type="time" value={editForm.opening_time} required={!!editForm.closing_time} onChange={e=>setEditForm({...editForm,opening_time:e.target.value})}/></label><label>{uiText("Closing time")}<input type="time" value={editForm.closing_time} required={!!editForm.opening_time} onChange={e=>setEditForm({...editForm,closing_time:e.target.value})}/></label></div><div className="form-actions"><button type="button" className="button secondary" onClick={() => setEditing(false)}>{uiText("Cancel")}</button><button className="button primary" disabled={update.isPending}>{update.isPending ? uiText("Saving…") : uiText("Save changes")}</button></div></form></div> : null}
    </>
  );
}

function CredentialsModal({ credentials, onClose }: { credentials: CredentialResult | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  if (!credentials) return null;
  async function copy(value: string) {
    await navigator.clipboard.writeText(value);
    showToast('Copied');
  }
  return (
    <div className="modal-backdrop">
      <div className="modal credentials-modal">
        <button className="icon-button modal-close" title={t('common.close')} onClick={onClose}><X /></button>
        <h2>{t('merchants.credentials')}</h2>
        <p className={credentials.whatsapp.sent ? 'credential-delivery success' : 'credential-delivery error'}>
          {t(credentials.whatsapp.sent ? 'merchants.messageSent' : 'merchants.messageFailed')}
        </p>
        {credentials.whatsapp.error ? <small className="form-error">{credentials.whatsapp.error}</small> : null}
        <div className="credential-row"><span>{t('merchants.code')}</span><strong>{credentials.merchantCode}</strong><button className="icon-button" title={uiText("Copy")} onClick={() => void copy(credentials.merchantCode)}><Copy /></button></div>
        <div className="credential-row"><span>{t('merchants.loginEmail')}</span><strong>{credentials.loginEmail}</strong><button className="icon-button" title={uiText("Copy")} onClick={() => void copy(credentials.loginEmail)}><Copy /></button></div>
        <div className="credential-row sensitive"><span>{t('merchants.oneTimePassword')}</span><strong>{credentials.temporaryPassword}</strong><button className="icon-button" title={uiText("Copy")} onClick={() => void copy(credentials.temporaryPassword)}><Copy /></button></div>
        <button className="button primary" onClick={onClose}>{t('common.close')}</button>
      </div>
    </div>
  );
}

function formatPhoneSafe(value: string) {
  const digits = String(value || '').replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : value;
}
