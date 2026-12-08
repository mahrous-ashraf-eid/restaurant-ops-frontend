const A=require('./analytics');let f=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)f++};
// target Fri 2026-11-27; previous Fridays: 11-20,11-13,11-06,10-30
const d={'2026-10-30':10,'2026-11-06':10,'2026-11-13':10,'2026-11-20':10,'2026-11-21':99};
let r=A.forecastItem(d,'2026-11-27');ok('flat 10 -> expected 10, uses only same weekday',Math.abs(r.expected-10)<1e-9&&r.n==4&&r.method=='avg_plus_trend');
r=A.forecastItem({'2026-10-30':10,'2026-11-06':12,'2026-11-13':14,'2026-11-20':16},'2026-11-27');ok('rising trend: 13 mean, slope 2 -> 18 capped at 1.5x mean=19.5 -> 18',Math.abs(r.expected-18)<1e-9);
r=A.forecastItem(d,'2026-11-27',{multiplier:1.3});ok('multiplier applied',Math.abs(r.expected-13)<1e-9&&r.multiplier==1.3);
r=A.forecastItem({'2026-11-13':8,'2026-11-20':12},'2026-11-27');ok('2 points: mean only, low confidence',r.expected==10&&r.method=='avg_same_weekday'&&r.confidence=='very_low');
r=A.forecastItem({'2026-11-20':7},'2026-11-27');ok('one data point',r.expected==7&&r.n==1);
r=A.forecastItem({},'2026-11-27');ok('no data -> 0, no crash',r.expected==0&&r.method=='no_data');
r=A.forecastItem({'2026-11-24':5},'2026-11-27');ok('new item with no same-weekday history',r.expected==0&&r.method=='no_same_weekday_history');
r=A.forecastItem({'2026-10-30':10,'2026-11-20':10},'2026-11-27');ok('missing weekdays inside range count as 0',r.n==4&&Math.abs(r.mean-5)<1e-9);
r=A.forecastItem({'2026-11-06':20,'2026-11-13':10,'2026-11-20':0,'2026-10-30':20},'2026-11-27');ok('declining trend floored at 0.5x mean',r.expected>=0.5*r.mean-1e-9);
process.exit(f?1:0)
