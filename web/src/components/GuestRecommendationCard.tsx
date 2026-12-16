import type { MenuItem } from '../lib/guestApi'

interface Props {
  itemId: string
  item?: MenuItem
  reasons: string[]
}

export function GuestRecommendationCard({ itemId, item, reasons }: Props) {
  const name = item?.name ?? itemId

  return (
    <article className="guest-rec-card">
      <div className="guest-rec-head">
        <div>
          <h3>{name}</h3>
          {item && (
            <p className="guest-rec-meta">
              {item.price} ₽{item.alcohol ? ' · 18+' : ''}
            </p>
          )}
        </div>
        {item && !item.available && (
          <span className="guest-badge guest-badge--warn">нет в наличии</span>
        )}
      </div>

      {reasons.length > 0 && (
        <ul className="guest-reasons">
          {reasons.map((reason, index) => (
            <li key={`${reason}-${index}`}>{reason}</li>
          ))}
        </ul>
      )}
    </article>
  )
}
