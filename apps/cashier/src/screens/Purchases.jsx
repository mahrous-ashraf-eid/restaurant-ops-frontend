import React, { useEffect, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Modal, Badge, useCardify, BranchChips } from '../components.jsx';

export default function Purchases() {
  const { t, lang, fmtMoney } = useLang();
  const { showToast, refreshLowStock, user } = useApp();
  const isOwner = !!user && user.role === 'owner';
  const [suppliers, setSuppliers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [receiving, setReceiving] = useState(false);
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [lowStock, setLowStock] = useState([]);
  const [allBranches, setAllBranches] = useState([]);
  const branchesCount = () => (allBranches.length || 0);
  const [prefill, setPrefill] = useState(null);
  const cardRef1 = useCardify(), cardRef2 = useCardify(), cardRef3 = useCardify();

  const load = async () => {
    setSuppliers(await api.get('/suppliers'));
    setPurchases(await api.get('/purchases'));
    setLowStock(await api.get('/inventory/low-stock'));
    if (isOwner) setAllBranches(await api.get('/branches').catch(() => []));
  };
  useEffect(() => { load(); }, []);

  return (
    <div className="page">
      <h1 className="page-title">{t('purchases')}</h1>
      <p className="page-sub">{t('suppliers')} · {suppliers.length}</p>
      <div className="toolbar">
        <button className="btn btn-primary btn-sm" onClick={() => setReceiving(true)}>+ {t('receiveStock')}</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setAddingSupplier(true)}>+ {t('supplier')}</button>
      </div>

      {lowStock.length > 0 && (
        <>
          <h3 style={{ marginBottom: 10, fontWeight: 800 }}>{t('lowStockReorder')} · {lowStock.length}</h3>
          <table ref={cardRef1} className="data-table cardify" style={{ marginBottom: 24 }}>
            <thead><tr><th>{t('name')}</th><th>{t('stock')}</th><th>{t('suggested')}</th><th>{t('supplier')}</th><th></th></tr></thead>
            <tbody>
              {lowStock.map(p => (
                <tr key={p.id}>
                  <td><strong>{lang === 'ar' ? p.name_ar : p.name_en}</strong></td>
                  <td><Badge tone={p.stock <= 0 ? 'red' : 'amber'}>{p.stock} {p.unit}</Badge></td>
                  <td>{p.suggested_qty} {p.unit}</td>
                  <td style={{ color: 'var(--muted)' }}>{p.supplier_name || '—'}</td>
                  <td className="cell-actions"><button className="btn btn-dark btn-sm" onClick={() => setPrefill({
                    supplierId: p.supplier_id || '',
                    lines: [{ product_id: p.id, name: lang === 'ar' ? p.name_ar : p.name_en, qty: p.suggested_qty, cost: p.cost || '' }]
                  })}>{t('reorder')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h3 style={{ marginBottom: 10, fontWeight: 800 }}>{t('suppliers')}</h3>
      <table ref={cardRef2} className="data-table cardify" style={{ marginBottom: 24 }}>
        <thead><tr><th>{t('name')}</th><th>{t('phone')}</th><th>{t('purchaseCount')}</th><th>{t('totalSpent')}</th><th>{t('notes')}</th>{isOwner && <th>{t('recordBranches')}</th>}<th></th></tr></thead>
        <tbody>
          {suppliers.map(s => (
            <tr key={s.id}><td><strong>{s.name}</strong></td><td style={{ fontFamily: 'monospace' }}>{s.phone || '—'}</td><td><Badge tone={s.purchase_count > 0 ? 'green' : 'gray'}>{s.purchase_count || 0}</Badge></td><td style={{ fontWeight: 800 }}>{s.purchase_total > 0 ? fmtMoney(s.purchase_total) : '—'}</td><td style={{ color: 'var(--muted)' }}>{s.notes || '—'}</td>{isOwner && <td style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)' }}>{Array.isArray(s.branches) && s.branches.length ? (s.branches.length === branchesCount() ? t('allBranches') : s.branches.join('، ')) : t('allBranches')}</td>}<td className="cell-actions"><button className="btn btn-ghost btn-sm" onClick={() => setEditingSupplier(s)}>{t('edit')}</button></td></tr>
          ))}
        </tbody>
      </table>

      <h3 style={{ marginBottom: 10, fontWeight: 800 }}>{t('purchaseHistory')}</h3>
      <table ref={cardRef3} className="data-table cardify">
        <thead><tr><th>#</th><th>{t('supplier')}</th><th>{t('items')}</th><th>{t('total')}</th><th>{t('date')}</th><th></th></tr></thead>
        <tbody>
          {purchases.map(p => (
            <tr key={p.id}>
              <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>P-{String(p.id).padStart(6, '0')}</td>
              <td>{p.supplier_name || '—'}</td>
              <td style={{ fontSize: 'var(--fh-fs-15)' }}>{p.items.map(i => `${i.name} ×${i.qty}`).join('، ')}</td>
              <td style={{ fontWeight: 800 }}>{fmtMoney(p.total)}</td>
              <td style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)' }}>{p.created_at}</td>
              <td className="cell-actions"><button className="btn btn-dark btn-sm" onClick={() => setPrefill({
                supplierId: p.supplier_id || '',
                lines: p.items.map(i => ({ product_id: i.product_id, name: i.name, qty: i.qty, cost: i.cost }))
              })}>{t('repeatPurchase')}</button></td>
            </tr>
          ))}
          {purchases.length === 0 && <tr><td colSpan="6" style={{ textAlign: 'center', color: 'var(--muted)' }}>{t('noResults')}</td></tr>}
        </tbody>
      </table>

      {receiving && <ReceiveModal suppliers={suppliers} onClose={() => setReceiving(false)}
        onDone={() => { setReceiving(false); load(); refreshLowStock(); }} />}
      {prefill && <ReceiveModal suppliers={suppliers} prefill={prefill} onClose={() => setPrefill(null)}
        onDone={() => { setPrefill(null); load(); refreshLowStock(); }} />}
      {addingSupplier && <SupplierModal isOwner={isOwner} onClose={() => setAddingSupplier(false)}
        onDone={() => { setAddingSupplier(false); load(); }} />}
      {editingSupplier && <SupplierModal isOwner={isOwner} supplier={editingSupplier} onClose={() => setEditingSupplier(null)}
        onDone={() => { setEditingSupplier(null); load(); }} />}
    </div>
  );
}

function SupplierModal({ supplier, isOwner, onClose, onDone }) {
  const { t } = useLang();
  const { showToast } = useApp();
  const [f, setF] = useState({ name: supplier?.name || '', phone: supplier?.phone || '', notes: supplier?.notes || '' });
  const [brs, setBrs] = useState(Array.isArray(supplier?.branches) ? supplier.branches : []);
  const save = async () => {
    try {
      if (supplier) {
        await api.put(`/suppliers/${supplier.id}`, f);
        if (isOwner) await api.post('/suppliers/share', { id: supplier.id, branches: brs.length ? brs : '*' });
      } else await api.post('/suppliers', isOwner ? { ...f, branches: brs } : f);
      showToast(t('save')); onDone();
    } catch (e) { showToast(e.message, true); }
  };
  return (
    <Modal title={supplier ? t('editSupplier') : `+ ${t('supplier')}`} onClose={onClose}>
      <div className="field"><label>{t('name')}</label><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} autoFocus /></div>
      <div className="field"><label>{t('phone')}</label><input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></div>
      <div className="field"><label>{t('notes')}</label><input value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></div>
      {isOwner && <BranchChips value={brs} onChange={setBrs} />}
      <button className="btn btn-primary" style={{ width: '100%' }} onClick={save}>{t('save')}</button>
    </Modal>
  );
}

function ReceiveModal({ suppliers, prefill, onClose, onDone }) {
  const { t, lang, fmtMoney } = useLang();
  const { showToast } = useApp();
  const [supplierId, setSupplierId] = useState(prefill?.supplierId || suppliers[0]?.id || '');
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [lines, setLines] = useState(prefill?.lines || []);
  const [busy, setBusy] = useState(false);

  const searchProducts = async (q) => {
    setSearch(q);
    if (!q.trim()) return setResults([]);
    setResults((await api.get(`/products?search=${encodeURIComponent(q)}`)).slice(0, 6));
  };

  const addLine = (p) => {
    if (lines.some(l => l.product_id === p.id)) return;
    setLines([...lines, { product_id: p.id, name: lang === 'ar' ? p.name_ar : p.name_en, qty: '', cost: p.cost || '' }]);
    setSearch(''); setResults([]);
  };

  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.cost) || 0), 0);

  const save = async () => {
    const items = lines.filter(l => Number(l.qty) > 0).map(l => ({ product_id: l.product_id, qty: Number(l.qty), cost: Number(l.cost) || 0 }));
    if (!items.length) return showToast(t('items'), true);
    setBusy(true);
    try {
      await api.post('/purchases', { supplier_id: supplierId || null, items });
      showToast(t('save'));
      onDone();
    } catch (e) { showToast(e.message, true); setBusy(false); }
  };

  return (
    <Modal title={t('receiveStock')} onClose={onClose} wide>
      <div className="field">
        <label>{t('supplier')}</label>
        <select value={supplierId} onChange={e => setSupplierId(e.target.value)}>
          {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label>{t('searchPlaceholder')}</label>
        <input value={search} onChange={e => searchProducts(e.target.value)} placeholder={t('searchPlaceholder')} />
        {results.map(p => (
          <button key={p.id} className="cat-chip" style={{ marginTop: 6, marginInlineEnd: 6 }} onClick={() => addLine(p)}>
            {lang === 'ar' ? p.name_ar : p.name_en} · {fmtMoney(p.cost)}
          </button>
        ))}
      </div>
      {lines.map((l, i) => (
        <div key={l.product_id} style={{ display: 'grid', gridTemplateColumns: '1fr 90px 110px auto', gap: 8, alignItems: 'center', marginBottom: 8 }}>
          <span style={{ fontWeight: 700 }}>{l.name}</span>
          <input type="number" min="0" step="0.5" placeholder={t('qty')} value={l.qty}
            style={{ padding: '9px 10px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)' }}
            onChange={e => setLines(lines.map((x, y) => y === i ? { ...x, qty: e.target.value } : x))} />
          <input type="number" min="0" step="0.25" placeholder={t('cost')} value={l.cost}
            style={{ padding: '9px 10px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)' }}
            onChange={e => setLines(lines.map((x, y) => y === i ? { ...x, cost: e.target.value } : x))} />
          <button className="cl-del" onClick={() => setLines(lines.filter((_, y) => y !== i))}>✕</button>
        </div>
      ))}
      <div className="t-row grand" style={{ margin: '12px 0' }}><span>{t('total')}</span><span>{fmtMoney(total)}</span></div>
      <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !lines.length} onClick={save}>{t('confirm')}</button>
    </Modal>
  );
}
