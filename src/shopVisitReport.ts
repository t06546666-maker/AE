export type YesNo = boolean | null;
export type VisitDraft = {name:string;category:string;address:string;latitude:string;longitude:string;status:string;notes:string;follow_up_date:string;visit_date:string;main_location:string;route_name:string;route_from:string;route_to:string;sub_route:string;contact_number:string;visit_type:string;onboarded:YesNo;interested:YesNo;required_follow_up:YesNo;offers_collected:YesNo;additional_comments:string};
export type TrackedVisit = Omit<VisitDraft,'latitude'|'longitude'> & {id:string;latitude:number;longitude:number;manager_id:string;manager_name:string;created_at:string;updated_at:string};
export const indiaToday=(now=Date.now())=>new Date(now+19800000).toISOString().slice(0,10);
export function trackingDates(period:string,now=Date.now()){
 const today=indiaToday(now),date=new Date(today+'T00:00:00Z');
 if(period==='all')return{from:'',to:''};
 if(period==='week')date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7));
 if(period==='month')date.setUTCDate(1);
 return{from:date.toISOString().slice(0,10),to:today};
}
export const weekOfMonth=(date:string)=>date?'Week '+Math.ceil(Number(date.slice(8,10))/7):'Not recorded';
export const visitDateLabel=(date:string)=>date?date.split('-').reverse().join('/'):'Not recorded';
export const yesNoLabel=(value:YesNo|undefined)=>value===true?'Yes':value===false?'No':'Not recorded';
export const blankVisit=():VisitDraft=>({name:'',category:'',address:'',latitude:'',longitude:'',status:'visited',notes:'',follow_up_date:'',visit_date:indiaToday(),main_location:'',route_name:'',route_from:'',route_to:'',sub_route:'',contact_number:'',visit_type:'first',onboarded:null,interested:null,required_follow_up:null,offers_collected:null,additional_comments:''});
