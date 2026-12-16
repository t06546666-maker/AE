import {Link,useParams} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {apiFetch} from '../api';
import {LoadingState,ErrorState} from '../components/Common';
import {ShopVisitTracking} from '../components/ShopVisitTracking';
import {FieldVisitEmailReport} from '../components/FieldVisitEmailReport';
export function ManagerShopTracking(){
 const {id=''}=useParams();
 const q=useQuery({queryKey:['read-profile','manager',id],queryFn:()=>apiFetch<{profile:{full_name:string}}>(`/api/admin/field-managers/${encodeURIComponent(id)}/profile`),enabled:!!id});
 if(!id)return <p role="alert">Select a Field Manager first.</p>;
 return <div className="admin-directory-page"><Link className="button secondary" to={`/field-managers/${encodeURIComponent(id)}`}>Back to Field Manager profile</Link>{q.isPending?<LoadingState/>:q.isError?<ErrorState error={q.error} retry={()=>void q.refetch()}/>:<><FieldVisitEmailReport key={`email-${id}`} managerId={id}/><ShopVisitTracking key={id} admin managerId={id} managerName={q.data.profile.full_name}/></>}</div>;
}
