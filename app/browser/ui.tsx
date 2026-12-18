import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Asset, digits, format, isStock, money, percent } from './data'

const paths = {
  invest: 'M3 11 12 3l9 8v9a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  markets: 'M3 20V4m0 16h18M7 15l4-5 3 2 6-8',
  liquidity: 'M12 2C9 7 5 10 5 14a7 7 0 0 0 14 0c0-4-4-7-7-12ZM9 14q0 3 3 3',
  portfolio: 'M10 3a9 9 0 1 0 11 11H10V3ZM14 2v8h8a9 9 0 0 0-8-8Z',
  wallet: 'M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12a2 2 0 0 0 2 2h15V8m0 4h-4a2 2 0 0 0 0 4h4',
  down: 'm6 9 6 6 6-6',
  swap: 'M7 4v16m-4-4 4 4 4-4M17 20V4m-4 4 4-4 4 4',
  refresh: 'M20.8 10a9 9 0 0 0-16-4L3 9m0-6v6h6m-6 5a9 9 0 0 0 16 4l2-3m0 6v-6h-6',
  star: 'm12 2 3.05 6.53 7.1.88-5.2 4.97 1.3 7.12L12 18l-6.25 3.5 1.3-7.12-5.2-4.97 7.1-.88Z',
  close: 'M6 6l12 12M6 18 18 6',
  search: 'M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0Zm-2 5 6 6',
  info: 'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM12 11v6m0-10v.2',
  check: 'm4 12 5 5L20 6',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  shield: 'M12 2 4 5v6c0 6 5 9 8 11 3-2 8-5 8-11V5Z M8.5 12l2.3 2.3 4.7-5',
  copy: 'M9 9h12v12H9ZM15 5V3H3v12h2',
  trash: 'M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7',
  clock: 'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM12 6v6l4 2',
  cross: 'M5 12h14M12 5v14',
}
export function Icon({ name, size = 19, fill = false }: { name: keyof typeof paths; size?: number; fill?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
export function Coin({ asset, size = 36 }: { asset: Asset; size?: number }) {
  return <img className="coin" alt="" width={size} height={size} src={asset.image} />
}
export function Change({ value }: { value: number | null }) {
  if (value == null || !Number.isFinite(value)) return <span className="muted">—</span>
  return <span className={value >= 0 ? 'up' : 'loss'}>{percent(value)}</span>
}
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="dialog-body">
        <div className="row space">
          <h2>{title}</h2>
          <button className="iconbtn" aria-label="Cerrar" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Search({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="search">
      <Icon name="search" />
      <input
        aria-label="Buscar activos"
        placeholder="Buscar por nombre o símbolo"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button onClick={() => onChange('')} aria-label="Borrar búsqueda">
          <Icon name="close" size={17} />
        </button>
      )}
    </label>
  )
}
export const matches = (asset: Asset, query: string) =>
  (asset.name + ' ' + asset.symbol).toLowerCase().includes(query.toLowerCase().trim())

export function PickAsset({ assets, pick, close }: { assets: Asset[]; pick: (a: Asset) => void; close: () => void }) {
  const [query, setQuery] = useState('')
  const list = assets.filter((a) => matches(a, query))
  return (
    <Modal title="Elegí un activo" close={close}>
      <Search value={query} onChange={setQuery} />
      <div className="options">
        {list.map((a) => (
          <button key={a.id} className="pick" onClick={() => pick(a)}>
            <Coin asset={a} />
            <span>
              <b>{a.name}</b>
              <small>
                {a.symbol}
                {isStock(a) ? ' · xStocks' : ''}
              </small>
            </span>
            <span className="right">{money(a.price)}</span>
          </button>
        ))}
        {!list.length && <p>No encontramos ese activo.</p>}
      </div>
    </Modal>
  )
}
export function Favorite({ asset, active, onClick }: { asset: Asset; active: boolean; onClick: () => void }) {
  const label = (active ? 'Quitar de favoritos ' : 'Agregar a favoritos ') + asset.name
  return (
    <button
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={'iconbtn favorite ' + (active ? 'active' : '')}
      onClick={onClick}
    >
      <Icon name="star" fill={active} size={18} />
    </button>
  )
}
export function spark(nums: number[], width: number, height: number) {
  if (nums.length < 2) return ''
  const low = Math.min(...nums),
    high = Math.max(...nums)
  return nums
    .map(
      (v, i) =>
        (i ? 'L' : 'M') +
        ((i * width) / (nums.length - 1)).toFixed(2) +
        ',' +
        (high === low ? height / 2 : ((high - v) * height) / (high - low)).toFixed(2),
    )
    .join(' ')
}
export function AssetsTable({
  list,
  select,
  saved,
  favorite,
}: {
  list: Asset[]
  select: (a: Asset) => void
  saved: string[]
  favorite: (a: Asset) => void
}) {
  return (
    <div className="assets">
      <div className="asset-label">
        <span>Activo</span>
        <span>7 días</span>
        <span>Precio USD</span>
        <span>24 h</span>
      </div>
      {list.map((a) => (
        <div className="asset-row" key={a.id}>
          <button className="asset-select" onClick={() => select(a)}>
            <span className="row asset-name">
              <Coin asset={a} />
              <span>
                <b>{a.name}</b>
                <small>{a.symbol}</small>
              </span>
            </span>
            <svg
              className={'tiny ' + (a.trend.at(-1)! >= a.trend[0] ? 'up' : 'loss')}
              viewBox="-1 -2 104 33"
              aria-hidden="true"
            >
              <path
                stroke="currentColor"
                strokeWidth="1.55"
                fill="none"
                strokeLinejoin="round"
                d={spark(
                  a.trend.filter((_, i) => i % 3 === 0 || i === a.trend.length - 1),
                  101,
                  28,
                )}
              />
            </svg>
            <span>{format(a.price, digits(a.price), 2)}</span>
            <Change value={a.change} />
          </button>
          <Favorite asset={a} active={saved.includes(a.id)} onClick={() => favorite(a)} />
        </div>
      ))}
      {!list.length && <p className="muted">No hay activos que coincidan con esta selección.</p>}
    </div>
  )
}
