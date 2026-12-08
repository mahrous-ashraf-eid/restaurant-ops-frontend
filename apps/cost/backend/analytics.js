// Pure calculation functions for the cost app. No DB, no I/O, so they can be unit-tested with known inputs.
// Rounding is done only for display, never here.
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const sd=a=>{if(a.length<2)return null;const m=mean(a);return Math.sqrt(a.reduce((x,y)=>x+(y-m)*(y-m),0)/(a.length-1))};

// Actual vs theoretical usage.
// row: {item, unit, avg_cost, theoretical, actual, waste, count_loss, yield_measured}
//   theoretical = what the recipes say should have been used for the sales in the period (already divided by yield)
//   actual      = recorded stock going out (out + waste moves) in the period
//   waste       = the part of actual that was logged as waste
//   count_loss  = shortage found at stock counts in the period (positive number), not explained by moves
function varianceAnalysis(rows,opt={}){
  const pctTh=opt.pct_threshold==null?0.05:opt.pct_threshold,zTh=opt.z_threshold==null?2:opt.z_threshold;
  const out=rows.map(r=>{
    const variance=r.actual-r.theoretical,pct=r.theoretical>0?variance/r.theoretical:null,cost=variance*(r.avg_cost||0);
    return {...r,variance,variance_pct:pct,variance_cost:cost,theoretical_cost:r.theoretical*(r.avg_cost||0),actual_cost:r.actual*(r.avg_cost||0),waste_cost:(r.waste||0)*(r.avg_cost||0)};
  });
  const pcts=out.filter(r=>r.variance_pct!==null).map(r=>r.variance_pct),m=pcts.length>=5?mean(pcts):null,s=pcts.length>=5?sd(pcts):null;
  for(const r of out){
    r.z=(m!==null&&s&&r.variance_pct!==null)?(r.variance_pct-m)/s:null;
    r.flag_pct=r.variance_pct!==null&&Math.abs(r.variance_pct)>pctTh;
    r.flag_z=r.z!==null&&Math.abs(r.z)>zTh;
    r.flagged=r.flag_pct||r.flag_z;
    r.cause=cause(r);
    r.sentence=sentence(r);
  }
  out.sort((a,b)=>b.variance_cost-a.variance_cost);
  const t=out.reduce((a,r)=>({theoretical_cost:a.theoretical_cost+r.theoretical_cost,actual_cost:a.actual_cost+r.actual_cost,variance_cost:a.variance_cost+r.variance_cost,waste_cost:a.waste_cost+r.waste_cost}),{theoretical_cost:0,actual_cost:0,variance_cost:0,waste_cost:0});
  return {rows:out,totals:t,stats:{items:out.length,items_with_theoretical:pcts.length,mean_variance_pct:m,sd_variance_pct:s,z_available:m!==null&&!!s,pct_threshold:pctTh,z_threshold:zTh}};
}
function cause(r){
  if(r.theoretical<=0&&r.actual>0)return 'no_sales_usage';
  if(r.variance<=0)return 'within_expected';
  if((r.waste||0)>=0.6*r.variance)return 'waste_logged';
  if((r.count_loss||0)>0&&r.count_loss>=0.5*r.variance)return 'count_shortage';
  if(r.yield_measured===false)return 'yield_estimate';
  return 'portion_or_unrecorded';
}
const CAUSE_AR={no_sales_usage:'خرج من المخزن من غير مبيعات تستهلكه',within_expected:'ضمن المتوقع أو أقل',waste_logged:'هالك متسجّل',count_shortage:'نقص ظهر في الجرد ومش متسجّل',yield_estimate:'نسبة الاستفادة تقديرية، قِسها بتجربة فعلية',portion_or_unrecorded:'تقديم/تقطيع أكتر من الوصفة أو استهلاك مش متسجّل'};
function sentence(r){
  const f=n=>Math.round(n*10)/10;
  if(r.cause=='within_expected')return r.item+': الفعلي '+f(r.actual)+' '+(r.unit||'')+' مقابل المتوقع '+f(r.theoretical)+', ضمن المتوقع.';
  return r.item+': خرج '+f(r.actual)+' '+(r.unit||'')+' والمتوقع '+f(r.theoretical)+' (زيادة '+f(r.variance)+(r.variance_pct!==null?' = '+f(r.variance_pct*100)+'٪':'')+', قيمتها '+f(r.variance_cost)+' ج). السبب الأرجح: '+CAUSE_AR[r.cause]+'.';
}

// Demand forecast for ONE item at ONE branch. daily: {'YYYY-MM-DD':qty}. Days from the first sale date onward with no row count as 0.
function weekdayOf(ds){return new Date(ds+'T12:00:00Z').getUTCDay()}
function addDays(ds,n){const d=new Date(ds+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
function forecastItem(daily,target,opt){opt=opt||{};const N=Math.min(Math.max(opt.weeks||8,1),8),mult=opt.multiplier>0?opt.multiplier:1;
 const keys=Object.keys(daily).sort();if(!keys.length)return {expected:0,base:0,points:[],n:0,method:'no_data',confidence:'none',multiplier:mult};
 const first=keys[0],wd=weekdayOf(target),pts=[];
 for(let d=addDays(target,-7);d>=first&&pts.length<N;d=addDays(d,-7))pts.push({date:d,qty:daily[d]||0});
 pts.reverse();const n=pts.length;
 if(!n)return {expected:0,base:0,points:[],n:0,method:'no_same_weekday_history',confidence:'none',multiplier:mult,weekday:wd};
 const m=mean(pts.map(p=>p.qty));let base=m,method='avg_same_weekday',slope=0;
 if(n>=4){const xs=pts.map((_,i)=>i),mx=mean(xs);const den=xs.reduce((a,x)=>a+(x-mx)**2,0);slope=xs.reduce((a,x,i)=>a+(x-mx)*(pts[i].qty-m),0)/den;
  base=Math.max(0,m+slope*(n-mx));method='avg_plus_trend';
  base=Math.min(base,m*1.5);base=Math.max(base,m*0.5)}
 const expected=base*mult;
 return {expected,base,mean:m,slope,points:pts,n,method,multiplier:mult,weekday:wd,confidence:n>=6?'medium':n>=3?'low':'very_low'};}
module.exports={varianceAnalysis,CAUSE_AR,mean,sd,forecastItem,addDays,weekdayOf};
