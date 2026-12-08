import React, { useEffect, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Badge } from '../components.jsx';

// Named printers: add by name + IP, type (receipt per cashier / kitchen by section / office A4-A3), route categories and cashiers.
const TXT = {
  ar: { title: 'الطابعات بالاسم', hint: 'ضيف كل طابعة باسمها وعنوانها على الشبكة. طابعة المطبخ بتتربط بقسم الأصناف، وطابعة الكاشير بتتربط بالكاشير. طابعة المكتب (A4/A3) للتقارير والفواتير ومش محتاجة عنوان.', name: 'الاسم', type: 'النوع', ip: 'العنوان على الشبكة', add: 'إضافة طابعة', receipt: 'إيصال (كاشير)', kitchen: 'مطبخ (قسم)', office: 'مكتب A4/A3', test: 'تجربة', del: 'حذف', on: 'شغالة', off: 'موقوفة', cats: 'طابعة المطبخ لكل قسم أصناف', users: 'طابعة الإيصال لكل كاشير', def: 'الافتراضي (الإعداد القديم)', none: 'لسه مفيش طابعات بالاسم', sent: 'اتبعتت ورقة التجربة', bad: 'تعذر الحفظ', officeNote: 'بتطبع من المتصفح / ويندوز' },
  en: { title: 'Named printers', hint: 'Add each printer by name and IP. A kitchen printer is linked to a category section, a receipt printer to a cashier. The office printer (A4/A3) is for reports and invoices and needs no IP.', name: 'Name', type: 'Type', ip: 'IP:port', add: 'Add printer', receipt: 'Receipt (cashier)', kitchen: 'Kitchen (section)', office: 'Office A4/A3', test: 'Test', del: 'Delete', on: 'On', off: 'Off', cats: 'Kitchen printer per category section', users: 'Receipt printer per cashier', def: 'Default (old setting)', none: 'No named printers yet', sent: 'Test ticket sent', bad: 'Could not save', officeNote: 'prints from the browser / Windows' },
};

export default function PrintersPanel() {
  const { lang } = useLang();
  const x = TXT[lang === 'en' ? 'en' : 'ar'];
  const { showToast } = useApp();
  const [list, setList] = useState([]);
  const [cats, setCats] = useState([]);
  const [users, setUsers] = useState([]);
  const [nf, setNf] = useState({ name: '', type: 'kitchen', host: '' });
  const load = async () => {
    try { setList(await api.get('/printers')); } catch (e) { /* no access */ }
    try { const c = await api.get('/categories'); setCats(c.categories || c); } catch (e) { /* ignore */ }
    try { setUsers(await api.get('/users')); } catch (e) { /* ignore */ }
  };
  useEffect(() => { load(); }, []);
  const parse = (v) => { const [h, p] = String(v).trim().split(':'); return { host: h || '', ...(p ? { port: Number(p) } : {}) }; };
  const add = async () => {
    try { await api.post('/printers', { name: nf.name, type: nf.type, ...(nf.type === 'office' ? { host: nf.host.trim() ? parse(nf.host).host : '' } : parse(nf.host)) }); setNf({ name: '', type: nf.type, host: '' }); load(); }
    catch (e) { showToast(x.bad + ': ' + (e.message || ''), 'error'); }
  };
  const toggle = async (p) => { try { await api.put(`/printers/${p.id}`, { active: !p.active }); load(); } catch (e) { showToast(x.bad, 'error'); } };
  const del = async (p) => { if (!window.confirm(`${x.del}: ${p.name}?`)) return; try { await api.del(`/printers/${p.id}`); load(); } catch (e) { showToast(x.bad, 'error'); } };
  const test = async (p) => { try { await api.post(`/printers/${p.id}/test`, {}); showToast(x.sent, 'success'); } catch (e) { showToast(e.message || x.bad, 'error'); } };
  const setCat = async (c, v) => { try { await api.put(`/categories/${c.id}`, { printer_id: v ? Number(v) : null }); load(); } catch (e) { showToast(x.bad, 'error'); } };
  const setUser = async (u, v) => { try { await api.put(`/users/${u.id}/receipt-printer`, { printer_id: v ? Number(v) : null }); setUsers(users.map(z => z.id === u.id ? { ...z, receipt_printer_id: v ? Number(v) : null } : z)); } catch (e) { showToast(x.bad, 'error'); } };
  const kitchen = list.filter(p => p.type === 'kitchen' && p.active), receipt = list.filter(p => p.type === 'receipt' && p.active);
  const SEL = '.prn-sel{min-height:38px;padding:4px 10px;border-radius:10px;border:1px solid #cfc7b2;background:#fff;font:inherit;min-width:190px}';
  const typeLabel = (t) => x[t] || t;
  return (
    <div style={{ margin: '14px 0 18px' }}>
      <style>{SEL}</style>
      <h4 style={{ margin: '0 0 6px', fontWeight: 800 }}>🖨️ {x.title}</h4>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginBottom: 10 }}>{x.hint}</p>
      {list.length === 0 ? <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{x.none}</p> : (
        <table className="data-table" style={{ marginBottom: 10 }}>
          <thead><tr><th>{x.name}</th><th>{x.type}</th><th>IP</th><th></th></tr></thead>
          <tbody>
            {list.map(p => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{typeLabel(p.type)}</td>
                <td dir="ltr" style={{ textAlign: 'left' }}>{p.type === 'office' ? x.officeNote : `${p.host}:${p.port}`}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="btn btn-ghost btn-sm" onClick={() => toggle(p)}><Badge tone={p.active ? 'green' : 'gray'}>{p.active ? x.on : x.off}</Badge></button>{' '}
                  {p.type !== 'office' && <button className="btn btn-ghost btn-sm" onClick={() => test(p)}>{x.test}</button>}{' '}
                  <button className="btn btn-ghost btn-sm" onClick={() => del(p)}>{x.del}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="field" style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 140px' }}><label>{x.name}</label><input value={nf.name} maxLength={60} onChange={e => setNf({ ...nf, name: e.target.value })} /></div>
        <div style={{ flex: '1 1 130px' }}><label>{x.type}</label>
          <select value={nf.type} onChange={e => setNf({ ...nf, type: e.target.value })}>
            <option value="kitchen">{x.kitchen}</option><option value="receipt">{x.receipt}</option><option value="office">{x.office}</option>
          </select></div>
        <div style={{ flex: '1 1 160px' }}><label>{x.ip}</label><input value={nf.host} onChange={e => setNf({ ...nf, host: e.target.value })} placeholder="مثال: 192.168.1.50:9100" dir="ltr" style={{ textAlign: 'left' }} /></div>
        <button className="btn btn-dark" disabled={!nf.name.trim() || (nf.type !== 'office' && !nf.host.trim())} onClick={add}>{x.add}</button>
      </div>
      {kitchen.length > 0 && cats.length > 0 && (<>
        <h4 style={{ margin: '14px 0 6px', fontWeight: 800 }}>{x.cats}</h4>
        {cats.map(c => (
          <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
            <span style={{ flex: 1 }}>{c.label || c.name_ar}</span>
            <select className="prn-sel" value={c.printer_id || ''} onChange={e => setCat(c, e.target.value)}>
              <option value="">{x.def}</option>
              {kitchen.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        ))}
      </>)}
      {receipt.length > 0 && users.length > 0 && (<>
        <h4 style={{ margin: '14px 0 6px', fontWeight: 800 }}>{x.users}</h4>
        {users.filter(u => u.is_active !== 0).map(u => (
          <div key={u.id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
            <span style={{ flex: 1 }}>{u.name}</span>
            <select className="prn-sel" value={u.receipt_printer_id || ''} onChange={e => setUser(u, e.target.value)}>
              <option value="">{x.def}</option>
              {receipt.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        ))}
      </>)}
    </div>
  );
}
