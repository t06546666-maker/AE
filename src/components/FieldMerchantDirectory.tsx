import { uiText } from '../uiText';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, MapPin, Search, Store } from 'lucide-react';
import { useMerchantRoutes } from '../merchantRoutes';
type Merchant = { id: string; name: string; merchant_code: string; phone?: string; email?: string; address?: string; image_url?: string; route_name?: string; merchant_categories?: { name?: string } };
export function FieldMerchantDirectory({ merchants }: { merchants: Merchant[] }) {

  const {routes:dynamicRoutes}=useMerchantRoutes();
  const [search, setSearch] = useState(''); const [route, setRoute] = useState(''); const [page, setPage] = useState(1);
  const matching = useMemo(() => merchants.filter(merchant => (!route || merchant.route_name === route) && [merchant.name,merchant.merchant_code,merchant.phone,merchant.email,merchant.address,merchant.route_name].some(value => value?.toLowerCase().includes(search.trim().toLowerCase()))), [merchants,route,search]);
  const pages = Math.max(1,Math.ceil(matching.length / 20)); const current = Math.min(page,pages);
  return <section className="field-card-directory"><header className="field-page-title"><Link to="/field?section=home" aria-label={uiText("Back to home")}>←</Link><h1>{uiText("All Merchants")}</h1><Link className="button primary" to="/field?section=onboarding">{uiText("+ Add")}</Link></header>
    <form className="field-shop-search" role="search" onSubmit={event=>{event.preventDefault();setPage(1);}}><label className="field-directory-search"><Search size={20} /><input type="search" placeholder={uiText('Shop name, code, phone or location')} aria-label={uiText('Search merchants')} value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label><button type="submit" className="button primary">{uiText('Search')}</button>{search&&<button type="button" className="button secondary" onClick={()=>{setSearch('');setPage(1);}}>{uiText('Clear')}</button>}</form>
    <select aria-label={uiText("Filter merchants by route")} value={route} onChange={event => { setRoute(event.target.value); setPage(1); }}><option value="">{uiText("All routes")}</option>{dynamicRoutes.map(item => <option key={item}>{item}</option>)}</select>
    <p className="field-directory-count">{matching.length}{uiText(" merchants")}</p>
    <div className="field-merchant-cards">{matching.slice((current-1)*20,current*20).map(merchant => <Link key={merchant.id} to={`/field/merchants/${encodeURIComponent(merchant.id)}`} className="field-merchant-card">{merchant.image_url ? <img src={merchant.image_url} alt="" loading="lazy" /> : <span className="field-store-placeholder"><Store /></span>}<div><strong>{merchant.name}</strong><small>{uiText("Code: ")}{merchant.merchant_code}</small><small>{merchant.merchant_categories?.name || uiText("General")}</small><span><MapPin size={13} />{merchant.route_name || merchant.address || uiText("Location not added")}</span></div><ChevronRight size={18} /></Link>)}</div>
    {!matching.length && <p>{uiText("No merchants match your search.")}</p>}
    {pages > 1 && <div className="field-directory-pagination"><button disabled={current === 1} onClick={() => setPage(current-1)}>{uiText("Previous")}</button><span>{current} / {pages}</span><button disabled={current === pages} onClick={() => setPage(current+1)}>{uiText("Next")}</button></div>}
  </section>;
}
