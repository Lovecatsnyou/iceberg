const ids =
  'bruschetta cheese-plate olives hummus jerky shrimp steak-ribeye salmon pasta-carbonara eggplant chicken duck potato rice salad grilled-veg mashed-potato tiramisu fondant panna-cotta brownie fruit mors lemonade tea coffee water cappuccino bordeaux merlot chardonnay sauvignon dessert-wine champagne'.split(
    ' ',
  )
export default function Photo({ id }: { id: string }) {
  const i = ids.includes(id) ? ids.indexOf(id) : 35
  return (
    <span
      aria-hidden
      className="photo"
      style={{ backgroundPosition: (i % 6) * 20 + '% ' + Math.floor(i / 6) * 20 + '%' }}
    />
  )
}
