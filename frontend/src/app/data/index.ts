import type { Gender } from '../types';

export const GARMENT_TYPES = [
  'Vestido',
  'Blusa',
  'Camiseta',
  'Pantalón',
  'Falda',
  'Abrigo',
  'Chaqueta',
  'Jeans',
  'Shorts',
  'Conjunto',
  'Traje',
  'Zapatillas',
  'Botas',
  'Sandalias',
  'Tacones',
];
export const LENGTHS = ['Corto', 'Midi', 'Largo'];
export const CLOTHING_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
export const SHOE_SIZES = ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44'];
export const SIZES = CLOTHING_SIZES;

const FOOTWEAR_KEYWORDS = [
  'calzado',
  'zapatilla',
  'zapato',
  'tenis',
  'bota',
  'botin',
  'sandalia',
  'tacon',
  'mocasin',
  'alpargata',
  'plataforma',
  'stiletto',
  'chancla',
];

export function isFootwearType(type?: string, customFootwearTypes: string[] = []): boolean {
  if (!type) return false;
  const normalized = type
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  if (
    customFootwearTypes.some(
      t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim() === normalized
    )
  ) {
    return true;
  }

  return FOOTWEAR_KEYWORDS.some(keyword => normalized.includes(keyword));
}
export const GENDERS: Gender[] = ['Mujer', 'Hombre', 'Unisex'];

export const COLOR_OPTIONS = [
  { hex: '#000000', name: 'Negro' },
  { hex: '#FFFFFF', name: 'Blanco' },
  { hex: '#808080', name: 'Gris' },
  { hex: '#F5F5DC', name: 'Beige' },
  { hex: '#8B7355', name: 'Camel' },
  { hex: '#36454F', name: 'Azul Noche' },
  { hex: '#C0C0C0', name: 'Plata' },
  { hex: '#E8D5B7', name: 'Arena' },
];

export const formatPrice = (price: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(price);
