const ExcelJS=require('exceljs');
const active=row=>!['draft','rejected','cancelled'].includes(row.status);
const amount=row=>{const n=Number(row.amount_paise);if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid expense amount in report.');return n/100;};
const statusNames={draft:'Draft',submitted:'In review',corrections:'Corrections requested',approved:'Approved',rejected:'Rejected',paid:'Paid',cancelled:'Cancelled'};
async function expenseWorkbook(rows,filters={}){
 const book=new ExcelJS.Workbook();book.creator='AE Accounts';
 const summary=book.addWorksheet('Summary'),daily=book.addWorksheet('Daily totals'),detail=book.addWorksheet('Expense records');
 summary.columns=[{width:38},{width:28},{width:32}];
 summary.addRow(['AE Accounts expense report']);summary.addRow(['From',filters.from||'All dates']);summary.addRow(['To',filters.to||'All dates']);
 summary.addRow(['Accounts view',filters.bucket||'All accounts']);summary.addRow(['Department',filters.department||'All departments']);summary.addRow(['Employee ID',filters.employee||'All employees']);summary.addRow(['Status filter',statusNames[filters.status]||'All matching statuses']);
 summary.addRow(['Date filter basis',filters.bucket==='history'?'Payment date':'Expense / request date']);summary.addRow(['Generated at (IST)',new Date().toLocaleString('en-IN',{timeZone:'Asia/Kolkata',hour12:false})]);summary.addRow([]);
 summary.addRow(['Measure','Amount (INR)']);
 const metrics=[['Expense claims','C'],['Approved expenses (includes paid)','D'],['Paid expenses','E'],['Approved expenses unpaid','F'],['Money requests','G']];
 daily.addRow(['Daily expense and payment totals']);daily.addRow(['Expense / request totals use their recorded date. Paid expenses use payment date.']);daily.addRow(['Draft, rejected and cancelled records are excluded from these totals.']);
 daily.addRow(['Date','Expense count','Expense claims (INR)','Approved incl paid (INR)','Paid expenses (INR)','Approved unpaid (INR)','Money requests (INR)']);
 const byDate=new Map();const day=date=>{const key=date?String(date).slice(0,10):'Date unavailable';if(!byDate.has(key))byDate.set(key,[key,0,0,0,0,0,0]);return byDate.get(key);};
 for(const row of rows){amount(row);const value=Number(row.amount_paise);if(!active(row))continue;if(row.claim_type==='money_request'){day(row.requested_on||row.expense_date)[6]+=value;continue;}const d=day(row.expense_date);d[1]++;d[2]+=value;if(['approved','paid'].includes(row.status))d[3]+=value;if(row.status==='approved')d[5]+=value;if(row.status==='paid')day(row.payment_date)[4]+=value;}
 for(const key of [...byDate.keys()].sort()){const values=byDate.get(key);daily.addRow(values.map((value,i)=>i>=2?value/100:value));}
 const sums=[1,2,3,4,5,6].map(i=>[...byDate.values()].reduce((n,d)=>n+d[i],0)/(i>=2?100:1));
 const last=daily.rowCount,totalRow=last+1;daily.addRow(['Total',...['B','C','D','E','F','G'].map((c,i)=>({formula:last>=5?`SUM(${c}5:${c}${last})`:'0',result:sums[i]}))]);
 for(const [label,col]of metrics)summary.addRow([label,{formula:`'Daily totals'!${col}${totalRow}`,result:sums[col.charCodeAt(0)-66]}]);
 summary.addRow(['Exported records',rows.length]);summary.addRow(['Totals cover matching exported records only.']);
 detail.addRow(['Claim ID','Employee','Department','Expense type','Expense date','Expense details','Amount (INR)','Status','Payment method','Payment date','Payment reference','Payment note','Request type','Request date','Money needed by']);
 for(const row of rows)detail.addRow([row.id,row.profiles?.full_name||'',row.department,row.category,row.expense_date,row.reason,amount(row),statusNames[row.status]||row.status,row.payment_method||'',row.payment_date||'',row.payment_reference||'',row.payment_note||'',row.claim_type==='money_request'?'Money request':'Expense claim',row.requested_on||'',row.needed_by||'']);
 const detailLast=detail.rowCount;detail.addRow(['Total of exported records (all statuses)',null,null,null,null,null,{formula:detailLast>=2?`SUM(G2:G${detailLast})`:'0',result:rows.reduce((n,row)=>n+Number(row.amount_paise),0)/100}]);
 daily.columns=[{width:18},{width:16},...Array.from({length:5},()=>({width:25}))];detail.columns.forEach((col,i)=>col.width=i===5||i===11?42:i===0?38:24);
 for(const sheet of [summary,daily,detail]){sheet.eachRow(row=>{row.font={name:'Arial',size:10};row.alignment={vertical:'middle',wrapText:true};row.height=30;});sheet.pageSetup={orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0};}
 for(const [sheet,index]of [[summary,11],[daily,4],[detail,1]]){sheet.getRow(index).font={name:'Arial',size:10,bold:true,color:{argb:'FFFFFFFF'}};sheet.getRow(index).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF233B50'}};sheet.views=[{state:'frozen',ySplit:index}];}
 daily.getRow(totalRow).font={name:'Arial',size:10,bold:true};detail.getRow(detail.rowCount).font={name:'Arial',size:10,bold:true};
 for(const c of ['C','D','E','F','G'])daily.getColumn(c).numFmt='#,##0.00';for(let r=12;r<=16;r++)summary.getCell(r,2).numFmt='#,##0.00';detail.getColumn('G').numFmt='#,##0.00';
 detail.autoFilter={from:'A1',to:`O${Math.max(1,detailLast)}`};daily.autoFilter={from:'A4',to:`G${Math.max(4,last)}`};
 book.calcProperties.fullCalcOnLoad=true;
 return Buffer.from(await book.xlsx.writeBuffer());
}
module.exports={expenseWorkbook};
