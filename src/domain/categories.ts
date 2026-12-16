/** Default marketplace taxonomy (seeded; admins can edit categories afterwards). */
export const CATEGORY_TREE: { name: string; slug: string; icon: string; children?: { name: string; slug: string; children?: { name: string; slug: string }[] }[] }[] = [
  { name: "Fashion", slug: "fashion", icon: "shirt", children: [
    { name: "Clothing", slug: "clothing", children: [
      { name: "Men's Clothing", slug: "mens-clothing" },
      { name: "Women's Clothing", slug: "womens-clothing" },
      { name: "Shirts", slug: "shirts" },
      { name: "T-Shirts", slug: "t-shirts" },
      { name: "Trousers", slug: "trousers" },
      { name: "Jeans", slug: "jeans" },
      { name: "Dresses", slug: "dresses" },
      { name: "Jackets", slug: "jackets" },
      { name: "Outerwear", slug: "outerwear" },
    ] },
    { name: "Shoes", slug: "shoes", children: [
      { name: "Sneakers", slug: "sneakers" },
      { name: "Formal Shoes", slug: "formal-shoes" },
      { name: "Boots", slug: "boots" },
      { name: "Loafers", slug: "loafers" },
      { name: "Sandals", slug: "sandals" },
    ] },
    { name: "Bags", slug: "bags", children: [
      { name: "Handbags", slug: "handbags" },
      { name: "Backpacks", slug: "backpacks" },
      { name: "Shoulder Bags", slug: "shoulder-bags" },
      { name: "Travel Bags", slug: "travel-bags" },
    ] },
  ] },
  { name: "Watches", slug: "watches", icon: "watch", children: [{ name: "Luxury Watches", slug: "luxury-watches" }, { name: "Smart Watches", slug: "smart-watches" }] },
  { name: "Jewellery", slug: "jewellery", icon: "gem", children: [{ name: "Rings", slug: "rings" }, { name: "Necklaces", slug: "necklaces" }] },
  { name: "Electronics", slug: "electronics", icon: "cpu", children: [
    { name: "Phones", slug: "phones", children: [{ name: "Smartphones", slug: "smartphones" }, { name: "Phone Accessories", slug: "phone-accessories" }] },
    { name: "Computers", slug: "computers", children: [{ name: "Laptops", slug: "laptops" }, { name: "Components", slug: "components" }] },
    { name: "Audio", slug: "audio" },
    { name: "Cameras", slug: "cameras" },
  ] },
  { name: "Home & Living", slug: "home-living", icon: "sofa", children: [{ name: "Furniture", slug: "furniture" }, { name: "Decor", slug: "decor" }, { name: "Kitchen", slug: "kitchen" }] },
  { name: "Beauty", slug: "beauty", icon: "sparkles", children: [{ name: "Fragrance", slug: "fragrance" }, { name: "Skincare", slug: "skincare" }] },
  { name: "Sports", slug: "sports", icon: "dumbbell", children: [{ name: "Fitness", slug: "fitness" }, { name: "Cycling", slug: "cycling" }] },
  { name: "Automotive", slug: "automotive", icon: "car", children: [{ name: "Car Accessories", slug: "car-accessories" }, { name: "Motorbikes", slug: "motorbikes" }] },
  { name: "Accessories", slug: "accessories", icon: "glasses", children: [
    { name: "Sunglasses", slug: "sunglasses" },
    { name: "Wallets", slug: "wallets" },
    { name: "Belts", slug: "belts" },
    { name: "Cufflinks", slug: "cufflinks" },
    { name: "Ties", slug: "ties" },
    { name: "Scarves", slug: "scarves" },
  ] },
  { name: "Collectibles", slug: "collectibles", icon: "crown", children: [{ name: "Vintage", slug: "vintage" }, { name: "Coins & Stamps", slug: "coins-stamps" }, { name: "Art", slug: "art" }] },
  { name: "Property", slug: "property", icon: "building", children: [{ name: "For Rent", slug: "property-rent" }, { name: "For Sale", slug: "property-sale" }] },
  { name: "Services", slug: "services", icon: "briefcase", children: [
    { name: "Tailoring", slug: "tailoring" },
    { name: "Fashion Design", slug: "fashion-design" },
    { name: "Repairs", slug: "repairs" },
    { name: "IT Services", slug: "it-services" },
    { name: "Software Development", slug: "software-development" },
    { name: "Graphic Design", slug: "graphic-design" },
    { name: "Photography", slug: "photography" },
    { name: "Beauty Services", slug: "beauty-services" },
    { name: "Home Services", slug: "home-services" },
    { name: "Professional Services", slug: "professional-services" },
  ] },
  { name: "Other", slug: "other", icon: "shapes" },
];

/**
 * The Fashion menu (header mega-menu and phone drawer). Every link is a real category
 * page; items that already live elsewhere in the tree (Wallets, Sunglasses under
 * Accessories; Watches and Jewellery as their own departments) link there rather than
 * being duplicated. Slugs added for this menu are created by migration
 * 20261213120000_fashion_categories.
 */
export const FASHION_MENU: { title: string; href: string; items: { name: string; href: string }[] }[] = [
  { title: "Clothing", href: "/category/clothing", items: ["shirts:Shirts", "t-shirts:T-Shirts", "trousers:Trousers", "jeans:Jeans", "dresses:Dresses", "jackets:Jackets", "outerwear:Outerwear", "mens-clothing:Men's Clothing", "womens-clothing:Women's Clothing"].map(item) },
  { title: "Shoes", href: "/category/shoes", items: ["sneakers:Sneakers", "formal-shoes:Formal Shoes", "boots:Boots", "loafers:Loafers", "sandals:Sandals"].map(item) },
  { title: "Bags", href: "/category/bags", items: ["handbags:Handbags", "backpacks:Backpacks", "shoulder-bags:Shoulder Bags", "travel-bags:Travel Bags", "wallets:Wallets"].map(item) },
  { title: "Accessories", href: "/category/accessories", items: ["belts:Belts", "cufflinks:Cufflinks", "watches:Watches", "sunglasses:Sunglasses", "ties:Ties", "scarves:Scarves", "jewellery:Jewellery"].map(item) },
];

function item(spec: string) {
  const [slug, name] = spec.split(":");
  return { name, href: `/category/${slug}` };
}
