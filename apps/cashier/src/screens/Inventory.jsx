import React, { useEffect, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Modal, Badge, PrintPortal, useCardify } from '../components.jsx';
import Icon from '../Icon.jsx';
import { defaultIconFor } from '../dishIcons.js';
import { code128Svg } from '../lib-barcode.js';
import { cairoDay } from '../cairoDay.js';

export default function Inventory() {
  const { t, lang, fmtMoney } = useLang();
  const { showToast, refreshLowStock, isManager, navIntent, setNavIntent } = useApp();
  const [products, setProducts] = useState([]);
  const [showArchived, setShowArchived] = useState(false);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [sort, setSort] = useState({ key: null, dir: 1 });
  const [editProduct, setEditProduct] = useState(null);
  const [adjustProduct, setAdjustProduct] = useState(null);
  const [labelProduct, setLabelProduct] = useState(null);
  const [moves, setMoves] = useState(null);
  const cardRef1 = useCardify(), cardRef2 = useCardify(), cardRef3 = useCardify();
  const [importing, setImporting] = useState(false);
  const [stocktake, setStocktake] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [importPreview, setImportPreview] = useState(null); // { dry result + parsed rows kept for confirm }
  const [importBusy, setImportBusy] = useState(false);
  const [reorder, setReorder] = useState(null);

  const parseCsv = (text) => {
    const rows = [];
    let cur = [''], inQ = false, ri = 0;
    const pushRow = () => { rows.push(cur); cur = ['']; };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') { if (text[i + 1] === '"') { cur[ri] += '"'; i++; } else inQ = false; }
        else cur[ri] += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ',') { cur.push(''); ri++; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; pushRow(); ri = 0; }
      else cur[ri] += ch;
    }
    if (cur.length > 1 || cur[0] !== '') pushRow();
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
  };

  const exportCsv = () => {
    const esc = (v) => { const x0 = String(v ?? ''); const x = /^[=+@\t\r]|^-(?![0-9.]+$)/.test(x0) ? "'" + x0 : x0; return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
    const head = 'name_ar,name_en,sku,barcode,category,unit,cost,price,stock,low_stock_at';
    const lines = products.map(p2 => [
      p2.name_ar, p2.name_en, p2.sku, p2.barcode,
      categories.find(c => c.id === p2.category_id)?.name_ar || '',
      p2.unit, p2.cost, p2.price, p2.stock, p2.low_stock_at,
    ].map(esc).join(','));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + head + '\n' + lines.join('\n') + '\n'], { type: 'text/csv' }));
    a.download = `fh-products-${cairoDay()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(t('exportCsv'));
  };

  const downloadTemplate = () => {
    const csv = 'name_ar,name_en,barcode,category,unit,cost,price,stock,low_stock_at\nمثال منتج,Sample Product,6221000000000,مشروبات,قطعة,10,15,50,5\n';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
    a.download = 'products-template.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const parseImportFile = async (file) => {
    const text = await file.text();
    const grid = parseCsv(text.replace(/^\ufeff/, ''));
    if (grid.length < 2) { showToast(t('importEmpty'), true); return null; }
    const head = grid[0].map(h => String(h).trim().toLowerCase());
    const col = (r, ...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0 && r[i] !== undefined && String(r[i]).trim() !== '') return r[i]; } return undefined; };
    return grid.slice(1).map(r => ({
      name_ar: col(r, 'name_ar', 'name', 'الاسم'),
      name_en: col(r, 'name_en'),
      sku: col(r, 'sku'),
      barcode: col(r, 'barcode', 'الباركود'),
      category: col(r, 'category', 'الفئة'),
      unit: col(r, 'unit', 'الوحدة'),
      cost: col(r, 'cost', 'التكلفة'),
      price: col(r, 'price', 'السعر'),
      stock: col(r, 'stock', 'المخزون'),
      low_stock_at: col(r, 'low_stock_at'),
    }));
  };

  const onImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportBusy(true);
    try {
      const rows = await parseImportFile(file);
      if (!rows) return;
      const res = await api.post('/products/import', { rows, dry: true });
      setImportResult(null);
      setImportPreview({ ...res, rows });
    } catch (err) { showToast(err.message, true); }
    finally { setImportBusy(false); }
  };

  const confirmImport = async () => {
    if (!importPreview) return;
    setImportBusy(true);
    try {
      const res = await api.post('/products/import', { rows: importPreview.rows });
      setImportPreview(null);
      setImportResult(res);
      load('');
      refreshLowStock();
    } catch (err) { showToast(err.message, true); }
    finally { setImportBusy(false); }
  };

  const undoImport = async () => {
    if (!importResult?.batch_id) return;
    setImportBusy(true);
    try {
      const res = await api.post(`/products/import/${importResult.batch_id}/undo`, {});
      showToast(`${t('importUndone')}: ${res.deleted}`);
      setImportResult(null);
      setImporting(false);
      load('');
      refreshLowStock();
    } catch (err) { showToast(err.message, true); }
    finally { setImportBusy(false); }
  };

  const load = async (q = search) => {
    if (showArchived) return setProducts(await api.get('/products?archived=1'));
    const url = q.trim() ? `/products?search=${encodeURIComponent(q)}` : '/products';
    setProducts(await api.get(url));
  };
  useEffect(() => { load(''); api.get('/categories').then(setCategories); api.get('/analysis/reorder').then(setReorder).catch(() => {}); }, [showArchived]);
  useEffect(() => { if (navIntent === 'lowOnly') { setLowOnly(true); setNavIntent(null); } }, [navIntent]);

  const toggleArchive = async (p) => {
    if (p.is_active && !confirm(t('confirmArchiveProduct'))) return;
    try {
      await api.put(`/products/${p.id}`, { is_active: p.is_active ? 0 : 1 });
      showToast(t('save'));
      load('');
      refreshLowStock();
    } catch (e) { showToast(e.message, true); }
  };

  function marginCell(p, fmtMoney) {
  const m = (Number(p.price) || 0) - (Number(p.cost) || 0);
  if (!(Number(p.cost) > 0)) return <span style={{ color: 'var(--muted)' }}>—</span>;
  const pct = Number(p.price) > 0 ? Math.round((m / Number(p.price)) * 100) : 0;
  return (
    <span style={{ whiteSpace: 'nowrap' }}>
      <strong style={{ color: m > 0 ? 'var(--primary)' : m < 0 ? 'var(--danger)' : 'var(--muted)' }}>{fmtMoney(m)}</strong>
      {' '}<span style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)' }}>{pct}%</span>
    </span>
  );
}

const stockBadge = (p) => {
    if (!p.track_stock) return <Badge tone="gray">∞</Badge>;
    if (p.stock <= 0) return <Badge tone="red">{t('outOfStock')}</Badge>;
    if (p.low_stock_at > 0 && p.stock <= p.low_stock_at) return <Badge tone="amber">{p.stock} {p.unit}</Badge>;
    return <Badge tone="green">{p.stock} {p.unit}</Badge>;
  };

  const marginOf = (p) => (Number(p.price) || 0) - (Number(p.cost) || 0);
  const sortVal = (p, k) => k === 'name' ? (lang === 'ar' ? p.name_ar : p.name_en)
    : k === 'margin' ? marginOf(p)
    : k === 'stock' ? (p.track_stock ? Number(p.stock) : Infinity)
    : Number(p[k]) || 0;
  const visible = products
    .filter(p => !lowOnly || (p.track_stock && p.low_stock_at > 0 && p.stock <= p.low_stock_at))
    .sort((a, b) => {
      if (!sort.key) return 0;
      const va = sortVal(a, sort.key), vb = sortVal(b, sort.key);
      const c = typeof va === 'string' ? va.localeCompare(vb, lang) : va - vb;
      return c * sort.dir;
    });
  const Th = ({ k, children }) => (
    <th style={{ cursor: 'pointer', userSelect: 'none' }} title={t('sortHint')}
      onClick={() => setSort(s2 => ({ key: k, dir: s2.key === k ? -s2.dir : 1 }))}>
      {children}{sort.key === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
    </th>
  );
  const stockValue = products.reduce((acc, p) => {
    if (!p.track_stock || !(p.stock > 0)) return acc;
    acc.cost += p.stock * (p.cost || 0);
    acc.retail += p.stock * p.price;
    return acc;
  }, { cost: 0, retail: 0 });
  return (
    <div className="page">
      <h1 className="page-title">{t('inventory')}</h1>
      <p className="page-sub">
        {lowOnly ? `${visible.length} / ${products.length}` : products.length}
        {stockValue.retail > 0 && ` · ${t('stockValueCost')}: ${fmtMoney(stockValue.cost)} · ${t('stockValueRetail')}: ${fmtMoney(stockValue.retail)}`}
      </p>
      <div className="toolbar">
        <input className="search-input" autoComplete="off" placeholder={t('searchPlaceholder')} value={search}
          onChange={e => { setSearch(e.target.value); load(e.target.value); }} />
        <button className={`btn btn-sm ${lowOnly ? 'btn-dark' : 'btn-ghost'}`} onClick={() => setLowOnly(!lowOnly)}>{t('lowOnly')}</button>
        <button className="btn btn-ghost btn-sm" onClick={async () => setMoves(await api.get('/inventory/movements'))}>{t('stockMoves')}</button>
        <button className="btn btn-ghost btn-sm" onClick={exportCsv}>{t('exportCsv')}</button>
        {isManager && <button className="btn btn-ghost btn-sm" onClick={() => { setImportResult(null); setImporting(true); }}>{t('importCsv')}</button>}
        {isManager && !showArchived && <button className="btn btn-ghost btn-sm" onClick={() => setStocktake(true)}>{t('stocktake')}</button>}
        {isManager && <button className={`btn btn-sm ${showArchived ? 'btn-dark' : 'btn-ghost'}`} onClick={() => setShowArchived(!showArchived)}>{t('archive')}</button>}
        {isManager && !showArchived && <button className="btn btn-dark btn-sm" onClick={() => setEditProduct({})}>+ {t('addProduct')}</button>}
      </div>
      {reorder && reorder.items.length > 0 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="sec-head"><h3>{t('reorderSuggest')} ({t('estLabel')})</h3></div>
          <table className="sp-table">
            <thead><tr><th>{t('product')}</th><th>{t('stock')}</th><th>{t('avgDailyUse')}</th><th>{t('reorderPoint')}</th><th>{t('suggestOrderQty')}</th></tr></thead>
            <tbody>
              {reorder.items.map(p => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.stock} {p.unit}</td>
                  <td>{p.avgDailyUsage} {p.unit}</td>
                  <td>{p.reorderPoint} {p.unit}</td>
                  <td><strong>{p.suggestOrder} {p.unit}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="sp-muted" style={{ marginTop: 6, fontSize: 'var(--fh-fs-13)' }}>{t('reorderHow')}</div>
        </div>
      )}
      <table ref={cardRef1} className="data-table cardify">
        <thead>
          <tr>
            <Th k="name">{t('name')}</Th><th>{t('category')}</th><th>{t('barcode')}</th>
            <Th k="price">{t('price')}</Th><Th k="cost">{t('cost')}</Th><Th k="margin">{t('margin')}</Th><Th k="stock">{t('stock')}</Th><th></th>
          </tr>
        </thead>
        <tbody>
          {visible.map(p => (
            <tr key={p.id}>
              <td><strong>{lang === 'ar' ? p.name_ar : p.name_en}</strong><br /><span style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)' }}>{p.sku}</span></td>
              <td>{lang === 'ar' ? categories.find(c => c.id === p.category_id)?.name_ar : categories.find(c => c.id === p.category_id)?.name_en}</td>
              <td style={{ fontFamily: 'monospace', fontSize: 'var(--fh-fs-13)' }}>{p.barcode}</td>
              <td>{fmtMoney(p.price)}</td>
              <td>{fmtMoney(p.cost)}</td>
              <td>{marginCell(p, fmtMoney)}</td>
              <td>{stockBadge(p)}</td>
              <td className="cell-actions" style={{ whiteSpace: 'nowrap' }}>
                {isManager ? (
                  <>
                    {!showArchived && <button className="btn btn-ghost btn-sm" onClick={() => setEditProduct(p)}>{t('editProduct')}</button>}{' '}
                    {!showArchived && <button className="btn btn-ghost btn-sm" onClick={() => setEditProduct({ ...p, id: undefined, sku: '', barcode: '', stock: 0, name_ar: `${p.name_ar} (نسخة)`, name_en: `${p.name_en} (copy)` })}>{t('duplicateProduct')}</button>}{' '}
                    {!showArchived && <button className="btn btn-ghost btn-sm" onClick={() => setAdjustProduct(p)}>{t('adjustStock')}</button>}{' '}
                    {!showArchived && p.barcode ? <button className="btn btn-ghost btn-sm" onClick={() => setLabelProduct(p)}>{t('printLabel')}</button> : null}{' '}
                    <button className="btn btn-ghost btn-sm" style={showArchived ? { color: 'var(--primary)' } : { color: 'var(--danger)' }} onClick={() => toggleArchive(p)}>{showArchived ? t('restoreProduct') : t('archiveProduct')}</button>
                  </>
                ) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {moves && (
        <Modal title={t('stockMoves')} onClose={() => setMoves(null)} wide>
          <table ref={cardRef2} className="data-table cardify">
            <thead><tr><th>{t('time')}</th><th>{t('name')}</th><th>{t('change')}</th><th>{t('reason')}</th><th>{t('reference')}</th></tr></thead>
            <tbody>
              {moves.map(m => {
                const reasons = { sale: 'mvSale', return: 'mvReturn', revert: 'mvRevert', manual_adjustment: 'mvAdjust', opening_stock: 'mvOpening', purchase: 'mvPurchase', quick_edit_pos: 'mvQuickEdit', waste: 'mv_waste', expired: 'mv_expired', lost: 'mv_lost', stocktake: 'mv_stocktake' };
                return (
                  <tr key={m.id}>
                    <td style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)', whiteSpace: 'nowrap' }}>{m.created_at}</td>
                    <td><strong>{lang === 'ar' ? m.name_ar : (m.name_en || m.name_ar)}</strong></td>
                    <td><strong style={{ color: m.change > 0 ? 'var(--primary)' : 'var(--danger)' }}>{m.change > 0 ? `+${m.change}` : m.change} {m.unit || ''}</strong></td>
                    <td>{reasons[m.reason] ? t(reasons[m.reason]) : m.reason}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: 'var(--fh-fs-13)', color: 'var(--muted)' }}>{m.ref || '—'}</td>
                  </tr>
                );
              })}
              {moves.length === 0 && <tr><td colSpan="5" style={{ textAlign: 'center', color: 'var(--muted)' }}>{t('noResults')}</td></tr>}
            </tbody>
          </table>
        </Modal>
      )}
      {importing && (
        <Modal title={t('importCsv')} onClose={() => { setImporting(false); setImportPreview(null); }}>
          <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-15)', margin: '0 0 12px' }}>{t('importHint')}</p>
          <button className="btn btn-ghost btn-sm" style={{ marginBottom: 12 }} onClick={downloadTemplate}>{t('downloadTemplate')}</button>
          <div className="field">
            <input type="file" accept=".csv,text/csv" onChange={onImportFile} disabled={importBusy} />
          </div>
          {importPreview && (
            <div style={{ marginTop: 8 }}>
              <Badge tone="green">{t('importOkRows')}: {importPreview.ok_count}</Badge>{' '}
              {importPreview.err_count > 0 && <Badge tone="red">{t('importErrRows')}: {importPreview.err_count}</Badge>}
              {importPreview.preview_truncated && <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{t('importPreviewTrunc')}</p>}
              <ul style={{ margin: '10px 0', paddingInlineStart: 18, fontSize: 'var(--fh-fs-13)', maxHeight: 200, overflow: 'auto' }}>
                {importPreview.preview.map((x, i) => (
                  <li key={i} style={{ color: x.ok ? 'var(--muted)' : 'var(--red)' }}>
                    {t('rowLabel')} {x.row}: {x.ok ? `${x.name} — ${x.price}` : t(x.reason)}
                  </li>
                ))}
              </ul>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-primary" style={{ flex: 1 }} disabled={importBusy || importPreview.ok_count === 0} onClick={confirmImport}>
                  {t('importConfirm')} ({importPreview.ok_count})
                </button>
                <button className="btn btn-ghost" onClick={() => setImportPreview(null)}>{t('cancel')}</button>
              </div>
            </div>
          )}
          {importResult && (
            <div style={{ marginTop: 8 }}>
              <Badge tone="green">{t('importedCount')}: {importResult.imported}</Badge>{' '}
              {importResult.skipped_total > 0 && <Badge tone="amber">{t('skippedCount')}: {importResult.skipped_total}</Badge>}
              {importResult.skipped.length > 0 && (
                <ul style={{ margin: '10px 0 0', paddingInlineStart: 18, fontSize: 'var(--fh-fs-13)', color: 'var(--muted)', maxHeight: 160, overflow: 'auto' }}>
                  {importResult.skipped.map((x, i) => <li key={i}>{t('rowLabel')} {x.row}: {t(x.reason)}</li>)}
                </ul>
              )}
              {importResult.batch_id && (
                <button className="btn btn-ghost btn-sm" style={{ marginTop: 10, width: '100%' }} disabled={importBusy} onClick={undoImport}>
                  {t('importUndo')}
                </button>
              )}
            </div>
          )}
        </Modal>
      )}
      {editProduct && (
        <ProductModal product={editProduct} categories={categories}
          onClose={() => setEditProduct(null)}
          onSaved={() => { setEditProduct(null); load(); refreshLowStock(); }} />
      )}
      {labelProduct && (
        <LabelsModal product={labelProduct} onClose={() => setLabelProduct(null)} />
      )}
      {stocktake && <StocktakeModal products={products} onClose={() => setStocktake(false)}
        onDone={() => { setStocktake(false); load(''); refreshLowStock(); }} />}
      {adjustProduct && (
        <AdjustModal product={adjustProduct}
          onClose={() => setAdjustProduct(null)}
          onSaved={() => { setAdjustProduct(null); load(); refreshLowStock(); }} />
      )}
    </div>
  );
}

function ProductModal({ product, categories, onClose, onSaved }) {
  const { t } = useLang();
  const { showToast } = useApp();
  const isNew = !product.id;
  const [f, setF] = useState({
    name_ar: product.name_ar || '', name_en: product.name_en || '',
    sku: product.sku || '', barcode: product.barcode || '',
    category_id: product.category_id || '',
    unit: product.unit || 'قطعة', cost: product.cost ?? 0,
    price: product.price ?? '', stock: product.stock ?? 0,
    low_stock_at: product.low_stock_at ?? 5,
    supplier_id: product.supplier_id || ''
  });
  const [suppliers, setSuppliers] = useState([]);
  const [zeroWarned, setZeroWarned] = useState(false);
  useEffect(() => { api.get('/suppliers').then(setSuppliers).catch(() => {}); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    if (isNew && !f.category_id) return showToast('اختر تصنيف للصنف قبل الحفظ — من غير تصنيف الصنف بيتسجل «من غير تصنيف» ومش بيظهر صح في تقارير الفئات', true);
    if (isNew && Number(f.stock) <= 0 && !zeroWarned) { setZeroWarned(true); return showToast('الصنف ده بيتتبع مخزون ورصيده صفر: مش هيتباع لحد ما تدخّل رصيد. اضغط «حفظ» تاني لو ده مقصود', true); }
    try {
      if (isNew) await api.post('/products', { ...f, price: Number(f.price), cost: Number(f.cost), stock: Number(f.stock), low_stock_at: Number(f.low_stock_at) });
      else await api.put(`/products/${product.id}`, { ...f, price: Number(f.price), cost: Number(f.cost), low_stock_at: Number(f.low_stock_at) });
      showToast(t('save'));
      onSaved();
    } catch (e) { showToast(e.message, true); }
  };

  return (
    <Modal title={isNew ? t('addProduct') : t('editProduct')} onClose={onClose}>
      <div className="field"><label>{t('name')}</label><input value={f.name_ar} onChange={set('name_ar')} autoFocus /></div>
      <div className="field"><label>{t('nameEn')}</label><input value={f.name_en} onChange={set('name_en')} /></div>
      <div className="field-row">
        <div className="field"><label>{t('sku')}</label><input value={f.sku} onChange={set('sku')} /></div>
        <div className="field"><label>{t('barcode')}</label><input value={f.barcode} onChange={set('barcode')} /></div>
      </div>
      <div className="field-row">
        <div className="field"><label>{t('category')}</label>
          <select value={f.category_id} onChange={set('category_id')}>
            <option value="">— اختر التصنيف —</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name_ar}</option>)}
          </select>
        </div>
        <div className="field"><label>{t('unit')}</label>
          <select value={f.unit} onChange={set('unit')}>
            {['قطعة', 'كجم', 'علبة', 'كيس', 'زجاجة', 'كوب', 'كرتونة'].map(u => <option key={u}>{u}</option>)}
          </select>
        </div>
      </div>
      <div className="field-row">
        <div className="field"><label>{t('price')}</label><input type="number" min="0" step="0.25" value={f.price} onChange={set('price')} /></div>
        <div className="field"><label>{t('cost')}</label><input type="number" min="0" step="0.25" value={f.cost} onChange={set('cost')} /></div>
      </div>
      <div className="field-row">
        {isNew && <div className="field"><label>{t('stock')}</label><input type="number" step="0.5" value={f.stock} onChange={set('stock')} /></div>}
        <div className="field"><label>{t('lowStock')}</label><input type="number" min="0" value={f.low_stock_at} onChange={set('low_stock_at')} /></div>
      </div>
      <div className="field"><label>{t('supplier')}</label>
        <select value={f.supplier_id} onChange={set('supplier_id')}>
          <option value="">—</option>
          {suppliers.map(sup => <option key={sup.id} value={sup.id}>{sup.name}</option>)}
        </select>
      </div>
      <button className="btn btn-primary" style={{ width: '100%' }} onClick={save}>{t('save')}</button>
      {!isNew && <RecipeEditor productId={product.id} />}
    </Modal>
  );
}

function RecipeEditor({ productId }) {
  const { t, lang } = useLang();
  const { showToast } = useApp();
  const [lines, setLines] = useState(null);
  const [products, setProducts] = useState([]);
  const [newIng, setNewIng] = useState('');
  const [newQty, setNewQty] = useState('');

  const load = () => api.get(`/products/${productId}/recipe`).then(setLines).catch(e => showToast(e.message, true));
  useEffect(() => { load(); api.get('/products').then(setProducts).catch(() => {}); }, [productId]);

  if (!lines) return null;
  const recipeCost = lines.reduce((s, l) => s + l.qty * (l.cost || 0), 0);
  const usedIds = new Set(lines.map(l => l.ingredient_id));
  const candidates = products.filter(p => p.id !== productId && !usedIds.has(p.id) && p.is_active);

  const addLine = () => {
    const qty = Number(newQty);
    if (!newIng || !(qty > 0)) return;
    const p = products.find(x => x.id === Number(newIng));
    setLines([...lines, { ingredient_id: p.id, qty, name_ar: p.name_ar, name_en: p.name_en, unit: p.unit, cost: p.cost, stock: p.stock }]);
    setNewIng(''); setNewQty('');
  };
  const save = async () => {
    try {
      const saved = await api.put(`/products/${productId}/recipe`, { lines: lines.map(l => ({ ingredient_id: l.ingredient_id, qty: Number(l.qty) })) });
      setLines(saved);
      showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };

  return (
    <div style={{ marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <b>{t('recipe')}</b>
        <span className="muted">{t('recipeCost')}: {recipeCost.toFixed(2)}</span>
      </div>
      {lines.length === 0 && <div className="muted" style={{ marginBottom: 8 }}>{t('noRecipeYet')}</div>}
      {lines.map((l, i) => (
        <div key={l.ingredient_id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
          <span style={{ flex: 1 }}>{lang === 'ar' ? l.name_ar : l.name_en}</span>
          <input type="number" min="0.01" step="0.01" style={{ width: 80 }} value={l.qty}
            onChange={e => setLines(lines.map((x, j) => j === i ? { ...x, qty: e.target.value } : x))} />
          <span className="muted">{l.unit}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setLines(lines.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <select style={{ flex: 1 }} value={newIng} onChange={e => setNewIng(e.target.value)}>
          <option value="">{t('pickIngredient')}</option>
          {candidates.map(p => <option key={p.id} value={p.id}>{lang === 'ar' ? p.name_ar : p.name_en}</option>)}
        </select>
        <input type="number" min="0.01" step="0.01" placeholder={t('qtyPerUnit')} style={{ width: 90 }} value={newQty} onChange={e => setNewQty(e.target.value)} />
        <button className="btn btn-ghost btn-sm" onClick={addLine}>+</button>
      </div>
      <div className="muted" style={{ fontSize: 'var(--fh-fs-13)', marginBottom: 8 }}>{t('recipeHint')}</div>
      <button className="btn btn-secondary" style={{ width: '100%' }} onClick={save}>{t('saveRecipe')}</button>
    </div>
  );
}

function AdjustModal({ product, onClose, onSaved }) {
  const { t, lang } = useLang();
  const { showToast } = useApp();
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('manual_adjustment');
  const [note, setNote] = useState('');

  const save = async (sign) => {
    const val = Number(delta);
    if (!(val > 0)) return showToast(t('qty'), true);
    try {
      await api.post(`/products/${product.id}/adjust`, { delta: sign * val, reason, note: note || undefined });
      showToast(t('save'));
      onSaved();
    } catch (e) { showToast(e.message, true); }
  };

  return (
    <Modal title={`${t('adjustStock')} — ${lang === 'ar' ? product.name_ar : product.name_en}`} onClose={onClose}>
      <div className="t-row" style={{ marginBottom: 14 }}><span>{t('stock')}</span><strong>{product.stock} {product.unit}</strong></div>
      <div className="field"><label>{t('qty')}</label><input type="number" min="0" step="0.5" className="big-input" value={delta} onChange={e => setDelta(e.target.value)} autoFocus /></div>
      <div className="field"><label>{t('reason')}</label>
        <select value={reason} onChange={e => setReason(e.target.value)}>
          {[['manual_adjustment', 'mvAdjust'], ['waste', 'mv_waste'], ['expired', 'mv_expired'], ['lost', 'mv_lost'], ['stocktake', 'mv_stocktake']].map(([v, k]) => <option key={v} value={v}>{t(k)}</option>)}
        </select>
      </div>
      <div className="field"><label>{t('notes')}</label><input value={note} onChange={e => setNote(e.target.value)} /></div>
      <div style={{ display: 'flex', gap: 10 }}>
        <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => save(1)}>+</button>
        <button className="btn btn-danger" style={{ flex: 1 }} onClick={() => save(-1)}>−</button>
      </div>
    </Modal>
  );
}


function LabelsModal({ product, onClose }) {
  const { t, lang, fmtMoney } = useLang();
  const [count, setCount] = useState(12);
  const name = lang === 'ar' ? product.name_ar : product.name_en;
  const labels = Array.from({ length: count }, (_, i) => i);
  const sheet = (
    <div className="labels-sheet">
      {labels.map(i => (
        <div className="price-label" key={i}>
          <div className="pl-name">{name}</div>
          <div className="pl-price">{fmtMoney(product.price)}</div>
          <div className="pl-barcode" dangerouslySetInnerHTML={{ __html: code128Svg(product.barcode) }} />
          <div className="pl-code">{product.barcode}</div>
        </div>
      ))}
    </div>
  );
  return (
    <Modal title={t('printLabels')} onClose={onClose} wide>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 14 }}>
        <label style={{ fontWeight: 600 }}>{t('labelsCount')}</label>
        <input type="number" min="1" max="60" value={count} onChange={e => setCount(Math.max(1, Math.min(60, Number(e.target.value) || 1)))}
          style={{ width: 80, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--fh-r-btn)', font: 'inherit' }} />
        <button className="btn btn-dark btn-sm" style={{ marginInlineStart: 'auto' }} onClick={() => window.print()}>{t('printLabels')}</button>
      </div>
      {sheet}
      <PrintPortal>{sheet}</PrintPortal>
    </Modal>
  );
}

function StocktakeModal({ products, onClose, onDone }) {
  const { t, lang, fmtMoney } = useLang();
  const { showToast } = useApp();
  const tracked = products.filter(p => p.track_stock);
  const [counts, setCounts] = useState({});
  const [saving, setSaving] = useState(false);
  const diffs = tracked
    .map(p => ({ p, counted: counts[p.id] === '' || counts[p.id] === undefined ? null : Number(counts[p.id]) }))
    .filter(x => x.counted !== null && !isNaN(x.counted) && x.counted !== x.p.stock);
  const costDelta = diffs.reduce((a, x) => a + (x.counted - x.p.stock) * (x.p.cost || 0), 0);

  const apply = async () => {
    if (!diffs.length) return;
    setSaving(true);
    try {
      for (const x of diffs) {
        await api.post(`/products/${x.p.id}/adjust`, { delta: x.counted - x.p.stock, reason: 'stocktake', note: t('stocktake') });
      }
      showToast(`${t('stocktake')} · ${diffs.length}`);
      onDone();
    } catch (e) { showToast(e.message, true); setSaving(false); }
  };

  return (
    <Modal title={t('stocktake')} onClose={onClose} wide>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginTop: 0 }}>{t('stocktakeHint')}</p>
      <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
        <table ref={cardRef3} className="data-table cardify">
          <thead><tr><th>{t('name')}</th><th>{t('stock')}</th><th>{t('stocktakeCounted')}</th><th>{t('change')}</th></tr></thead>
          <tbody>
            {tracked.map(p => {
              const c = counts[p.id];
              const diff = (c === '' || c === undefined) ? null : Number(c) - p.stock;
              return (
                <tr key={p.id}>
                  <td><strong>{lang === 'ar' ? p.name_ar : p.name_en}</strong></td>
                  <td>{p.stock} {p.unit}</td>
                  <td style={{ width: 110 }}>
                    <input type="number" min="0" step="0.5" style={{ width: 90 }} value={counts[p.id] ?? ''} placeholder="—"
                      onChange={e => setCounts({ ...counts, [p.id]: e.target.value })} />
                  </td>
                  <td>{diff === null ? '—' : <strong style={{ color: diff < 0 ? 'var(--danger)' : diff > 0 ? 'var(--ok)' : 'var(--muted)' }}>{diff > 0 ? '+' : ''}{diff}</strong>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="t-row" style={{ marginTop: 12 }}>
        <span>{diffs.length} {t('stocktakeChanged')}{costDelta !== 0 ? ` · ${fmtMoney(Math.round(costDelta * 100) / 100)}` : ''}</span>
        <button className="btn btn-primary" disabled={!diffs.length || saving} onClick={apply}>{t('stocktakeApply')}</button>
      </div>
    </Modal>
  );
}
