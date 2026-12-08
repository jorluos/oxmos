import React, { useState, useRef, useEffect } from 'react';
import { X, Plus, Upload, Loader2, Link, Trash2, Check, Pipette } from 'lucide-react';
import type { Product, ProductImage, ProductVariant } from '../../../types';
import { GENDERS, GARMENT_TYPES, CLOTHING_SIZES, SHOE_SIZES, COLOR_OPTIONS, isFootwearType } from '../../../data';
import axios from '../../../../axios';

const GARMENT_TYPES_STORAGE_KEY = 'oxmos_custom_garment_types';
const FOOTWEAR_TYPES_STORAGE_KEY = 'oxmos_custom_footwear_types';

type EyeDropperConstructor = new () => { open: () => Promise<{ sRGBHex: string }> };
type PickingTarget = 'custom' | { variantIndex: number } | null;

function getEyeDropper(): EyeDropperConstructor | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { EyeDropper?: EyeDropperConstructor }).EyeDropper;
}

function loadSavedList(storageKey: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map(v => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function readPixelHex(
  source: HTMLImageElement,
  displayRect: DOMRect,
  clientX: number,
  clientY: number
): string | null {
  if (!source.naturalWidth || !source.naturalHeight || !displayRect.width || !displayRect.height) {
    return null;
  }

  const scale = Math.max(displayRect.width / source.naturalWidth, displayRect.height / source.naturalHeight);
  const renderedWidth = source.naturalWidth * scale;
  const renderedHeight = source.naturalHeight * scale;
  const offsetX = (displayRect.width - renderedWidth) / 2;
  const offsetY = (displayRect.height - renderedHeight) / 2;

  const pixelX = Math.min(source.naturalWidth - 1, Math.max(0, Math.floor((clientX - displayRect.left - offsetX) / scale)));
  const pixelY = Math.min(source.naturalHeight - 1, Math.max(0, Math.floor((clientY - displayRect.top - offsetY) / scale)));

  const canvas = document.createElement('canvas');
  canvas.width = source.naturalWidth;
  canvas.height = source.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  try {
    ctx.drawImage(source, 0, 0);
    const data = ctx.getImageData(pixelX, pixelY, 1, 1).data;
    return rgbToHex(data[0], data[1], data[2]);
  } catch {
    return null;
  }
}

interface ColorOption {
  hex: string;
  name: string;
}

interface EditableVariant {
  sku: string;
  size: string;
  color_name: string;
  color_hex: string;
  price: number;
  stock: number | '';
  is_active: boolean;
}

function loadGarmentTypes(initialType?: string): string[] {
  const saved = loadSavedList(GARMENT_TYPES_STORAGE_KEY);
  const merged = [...GARMENT_TYPES];
  for (const item of [...saved, initialType]) {
    if (item && !merged.some(existing => existing.toLowerCase() === item.toLowerCase())) {
      merged.push(item);
    }
  }
  return merged;
}

function extractInitialColors(variants?: ProductVariant[]): ColorOption[] {
  if (!variants?.length) {
    return [{ hex: '#000000', name: 'Negro' }];
  }
  const map = new Map<string, ColorOption>();
  for (const v of variants) {
    const hex = (v.color_hex || '#000000').toUpperCase();
    const name = v.color_name || 'Negro';
    const key = `${hex}|${name.toLowerCase()}`;
    if (!map.has(key)) {
      map.set(key, { hex, name });
    }
  }
  return Array.from(map.values());
}

export interface ProductFormModalProps {
  initial: Product | null;
  onSave: (data: Omit<Product, 'id'> | Partial<Product>) => void;
  onClose: () => void;
}

export function ProductFormModal({ initial, onSave, onClose }: ProductFormModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const localPreviewMapRef = useRef<Map<string, string>>(new Map());
  const localImageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const colorSectionRef = useRef<HTMLDivElement>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showManualUrl, setShowManualUrl] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [garmentTypes, setGarmentTypes] = useState<string[]>(() => loadGarmentTypes(initial?.type));
  const [customFootwearTypes, setCustomFootwearTypes] = useState<string[]>(() =>
    loadSavedList(FOOTWEAR_TYPES_STORAGE_KEY)
  );
  const [newTypeModalOpen, setNewTypeModalOpen] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeIsFootwear, setNewTypeIsFootwear] = useState(false);
  const [newTypeError, setNewTypeError] = useState<string | null>(null);

  const [selectedColors, setSelectedColors] = useState<ColorOption[]>(() =>
    extractInitialColors(initial?.variants)
  );
  const [customColorName, setCustomColorName] = useState('');
  const [customColorHex, setCustomColorHex] = useState('#1E3A8A');
  const [bulkStock, setBulkStock] = useState<string>('10');
  const [pickingTarget, setPickingTarget] = useState<PickingTarget>(null);
  const [hoverColor, setHoverColor] = useState<string | null>(null);

  const initialCollectionNames = (initial?.collections ?? []).map(c => c.name?.toLowerCase());

  const [form, setForm] = useState({
    name: initial?.name ?? '',
    type: initial?.type ?? '',
    brand: initial?.brand ?? '',
    gender: initial?.gender ?? 'Mujer',
    base_price: (initial?.base_price !== undefined && initial?.base_price !== null
      ? Number(initial.base_price)
      : '') as number | '',
    original_price: (initial?.original_price !== undefined && initial?.original_price !== null
      ? Number(initial.original_price)
      : '') as number | '',
    short_description: initial?.short_description ?? '',
    material: initial?.material ?? '',
    care_instructions: initial?.care_instructions ?? '',
    is_new: initialCollectionNames.includes('nuevo'),
    is_offer:
      initialCollectionNames.includes('oferta') ||
      Boolean(initial?.original_price && initial.original_price > (initial.base_price ?? 0)),
    is_featured: initial?.is_featured ?? false,
    is_active: initial?.is_active ?? true,
    _images: (initial?.images?.map((i: ProductImage) => i.image_url) ?? []).filter(Boolean),
    _variants: (initial?.variants ?? []).map((v): EditableVariant => ({
      sku: v.sku ?? '',
      size: v.size,
      color_name: v.color_name || 'Negro',
      color_hex: (v.color_hex || '#000000').toUpperCase(),
      price: Number(v.price ?? 0),
      stock: Number(v.stock ?? 0),
      is_active: v.is_active ?? true,
    })),
  });

  useEffect(() => {
    const previewMap = localPreviewMapRef.current;
    return () => {
      previewMap.forEach(objectUrl => URL.revokeObjectURL(objectUrl));
      previewMap.clear();
    };
  }, []);

  useEffect(() => {
    if (!pickingTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickingTarget(null);
        setHoverColor(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickingTarget]);

  const isFootwear = isFootwearType(form.type, customFootwearTypes);
  const availableSizeList = isFootwear ? SHOE_SIZES : CLOTHING_SIZES;
  const selectedSizes = Array.from(new Set(form._variants.map(v => v.size)));

  const handleTypeChange = (nextType: string) => {
    const nextIsFootwear = isFootwearType(nextType, customFootwearTypes);
    const allowedSizes = nextIsFootwear ? SHOE_SIZES : CLOTHING_SIZES;
    setForm(f => ({
      ...f,
      type: nextType,
      _variants: f._variants.filter(v => allowedSizes.includes(v.size)),
    }));
  };

  const handleCreateType = () => {
    const trimmed = newTypeName.trim();
    if (!trimmed) {
      setNewTypeError('Ingresa el nombre del tipo de prenda');
      return;
    }

    const existing = garmentTypes.find(t => t.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      handleTypeChange(existing);
      setNewTypeName('');
      setNewTypeIsFootwear(false);
      setNewTypeError(null);
      setNewTypeModalOpen(false);
      return;
    }

    const updated = [...garmentTypes, trimmed];
    setGarmentTypes(updated);
    try {
      const customOnly = updated.filter(
        t => !GARMENT_TYPES.some(base => base.toLowerCase() === t.toLowerCase())
      );
      localStorage.setItem(GARMENT_TYPES_STORAGE_KEY, JSON.stringify(customOnly));
    } catch {
      // Ignore storage errors
    }

    let nextFootwearList = customFootwearTypes;
    if (newTypeIsFootwear && !customFootwearTypes.some(t => t.toLowerCase() === trimmed.toLowerCase())) {
      nextFootwearList = [...customFootwearTypes, trimmed];
      setCustomFootwearTypes(nextFootwearList);
      try {
        localStorage.setItem(FOOTWEAR_TYPES_STORAGE_KEY, JSON.stringify(nextFootwearList));
      } catch {
        // Ignore storage errors
      }
    }

    const nextIsFootwear = isFootwearType(trimmed, nextFootwearList);
    const allowedSizes = nextIsFootwear ? SHOE_SIZES : CLOTHING_SIZES;
    setForm(f => ({
      ...f,
      type: trimmed,
      _variants: f._variants.filter(v => allowedSizes.includes(v.size)),
    }));
    setNewTypeName('');
    setNewTypeIsFootwear(false);
    setNewTypeError(null);
    setNewTypeModalOpen(false);
  };

  const toggleSize = (size: string) => {
    const exists = form._variants.some(v => v.size === size);
    if (exists) {
      setForm(f => ({
        ...f,
        _variants: f._variants.filter(v => v.size !== size),
      }));
      return;
    }

    const colorsToUse = selectedColors.length > 0
      ? selectedColors
      : [{ hex: '#000000', name: 'Negro' }];

    if (selectedColors.length === 0) {
      setSelectedColors(colorsToUse);
    }

    const defaultStock = bulkStock === '' ? 10 : Math.max(0, Number(bulkStock));
    const basePrice = form.base_price === '' ? 0 : Number(form.base_price);

    setForm(f => ({
      ...f,
      _variants: [
        ...f._variants,
        ...colorsToUse.map((c): EditableVariant => ({
          sku: '',
          size,
          color_name: c.name,
          color_hex: c.hex.toUpperCase(),
          price: basePrice,
          stock: defaultStock,
          is_active: true,
        })),
      ],
    }));
  };

  const toggleColor = (color: ColorOption) => {
    const normalizedHex = color.hex.toUpperCase();
    const isSelected = selectedColors.some(
      c => c.hex.toUpperCase() === normalizedHex && c.name.toLowerCase() === color.name.toLowerCase()
    );

    if (isSelected) {
      setSelectedColors(prev =>
        prev.filter(
          c => !(c.hex.toUpperCase() === normalizedHex && c.name.toLowerCase() === color.name.toLowerCase())
        )
      );
      setForm(f => ({
        ...f,
        _variants: f._variants.filter(
          v => !(v.color_hex.toUpperCase() === normalizedHex && v.color_name.toLowerCase() === color.name.toLowerCase())
        ),
      }));
      return;
    }

    setSelectedColors(prev => [...prev, { hex: normalizedHex, name: color.name }]);

    if (selectedSizes.length > 0) {
      const defaultStock = bulkStock === '' ? 10 : Math.max(0, Number(bulkStock));
      const basePrice = form.base_price === '' ? 0 : Number(form.base_price);
      setForm(f => {
        const additions: EditableVariant[] = [];
        for (const size of selectedSizes) {
          const alreadyExists = f._variants.some(
            v =>
              v.size === size &&
              v.color_hex.toUpperCase() === normalizedHex &&
              v.color_name.toLowerCase() === color.name.toLowerCase()
          );
          if (!alreadyExists) {
            additions.push({
              sku: '',
              size,
              color_name: color.name,
              color_hex: normalizedHex,
              price: basePrice,
              stock: defaultStock,
              is_active: true,
            });
          }
        }
        return { ...f, _variants: [...f._variants, ...additions] };
      });
    }
  };

  const handleAddCustomColor = () => {
    const name = customColorName.trim();
    if (!name) return;
    const hex = /^#[0-9A-Fa-f]{6}$/.test(customColorHex) ? customColorHex.toUpperCase() : '#000000';
    const alreadyInList = selectedColors.some(
      c => c.hex.toUpperCase() === hex && c.name.toLowerCase() === name.toLowerCase()
    );
    if (!alreadyInList) {
      toggleColor({ hex, name });
    }
    setCustomColorName('');
  };

  const updateVariantField = (index: number, patch: Partial<EditableVariant>) => {
    setForm(f => ({
      ...f,
      _variants: f._variants.map((v, i) => (i === index ? { ...v, ...patch } : v)),
    }));
  };

  const removeVariant = (index: number) => {
    setForm(f => ({
      ...f,
      _variants: f._variants.filter((_, i) => i !== index),
    }));
  };

  const applyBulkStockToAll = () => {
    const qty = bulkStock === '' ? 0 : Math.max(0, Number(bulkStock));
    setForm(f => ({
      ...f,
      _variants: f._variants.map(v => ({ ...v, stock: qty })),
    }));
  };

  const applyPickedHex = (hex: string, target: PickingTarget) => {
    if (target === 'custom') {
      setCustomColorHex(hex);
    } else if (target && typeof target === 'object') {
      updateVariantField(target.variantIndex, { color_hex: hex });
    }
    setPickingTarget(null);
    setHoverColor(null);
    colorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const sampleColorFromPhoto = (
    imgEl: HTMLImageElement,
    imageUrl: string,
    clientX: number,
    clientY: number
  ): string | null => {
    const rect = imgEl.getBoundingClientRect();
    const localBlobUrl = localPreviewMapRef.current.get(imageUrl);
    if (localBlobUrl) {
      const cached = localImageCacheRef.current.get(localBlobUrl);
      if (cached && cached.complete) {
        const hex = readPixelHex(cached, rect, clientX, clientY);
        if (hex) return hex;
      }
    }
    return readPixelHex(imgEl, rect, clientX, clientY);
  };

  const handlePhotoEyeDropperMove = (e: React.MouseEvent<HTMLImageElement>, imageUrl: string) => {
    if (!pickingTarget) return;
    const hex = sampleColorFromPhoto(e.currentTarget, imageUrl, e.clientX, e.clientY);
    if (hex) setHoverColor(hex);
  };

  const handlePhotoEyeDropperClick = async (e: React.MouseEvent<HTMLImageElement>, imageUrl: string) => {
    if (!pickingTarget) return;
    e.stopPropagation();
    const hex = sampleColorFromPhoto(e.currentTarget, imageUrl, e.clientX, e.clientY);
    if (hex) {
      applyPickedHex(hex, pickingTarget);
      return;
    }

    const EyeDropperCtor = getEyeDropper();
    if (EyeDropperCtor) {
      try {
        const dropper = new EyeDropperCtor();
        const result = await dropper.open();
        if (result?.sRGBHex) {
          applyPickedHex(result.sRGBHex.toUpperCase(), pickingTarget);
          return;
        }
      } catch {
        // Usuario canceló
      }
    }
    setPickingTarget(null);
    setHoverColor(null);
  };

  const uploadFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;

    setUploading(true);
    setUploadError(null);

    const uploadedUrls: string[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (!file.type.startsWith('image/')) continue;

        const formData = new FormData();
        formData.append('image', file);

        const res = await axios.post('/api/admin/upload-image', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });

        if (res.data?.success && res.data?.url) {
          const objectUrl = URL.createObjectURL(file);
          localPreviewMapRef.current.set(res.data.url, objectUrl);
          const preload = new Image();
          preload.src = objectUrl;
          localImageCacheRef.current.set(objectUrl, preload);
          uploadedUrls.push(res.data.url);
        }
      }

      if (uploadedUrls.length > 0) {
        setForm(f => ({
          ...f,
          _images: [...f._images.filter(Boolean), ...uploadedUrls],
        }));
      }
    } catch (err: any) {
      console.error('Error subiendo imagen:', err);
      const msg = err.response?.data?.message || err.message || 'Error al subir la imagen';
      setUploadError(msg);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      uploadFiles(e.target.files);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      uploadFiles(e.dataTransfer.files);
    }
  };

  const removeImage = (indexToRemove: number) => {
    setForm(f => ({
      ...f,
      _images: f._images.filter((_, idx) => idx !== indexToRemove),
    }));
  };

  const handleSave = () => {
    if (!form.name.trim()) {
      alert('Ingresa el nombre del producto');
      return;
    }
    if (form.base_price === '' || Number.isNaN(Number(form.base_price))) {
      alert('Ingresa el precio base del producto');
      return;
    }
    if (form._variants.length === 0) {
      alert('Selecciona al menos una talla para el producto');
      return;
    }

    const basePrice = Number(form.base_price);
    const originalPrice =
      form.is_offer && form.original_price !== '' && !Number.isNaN(Number(form.original_price))
        ? Number(form.original_price)
        : null;

    if (originalPrice !== null && originalPrice < basePrice) {
      alert('El precio anterior debe ser mayor o igual al precio base');
      return;
    }

    const preservedCollections = (initial?.collections ?? [])
      .map(c => c.name)
      .filter(name => name && !['nuevo', 'oferta'].includes(name.toLowerCase()));

    const nextCollections = [...preservedCollections];
    if (form.is_new) nextCollections.push('Nuevo');
    if (form.is_offer) nextCollections.push('Oferta');

    const cleanImages = form._images.filter(Boolean);
    const cleanVariants = form._variants.map(v => ({
      sku: v.sku || '',
      size: v.size,
      color_name: v.color_name.trim() || 'Negro',
      color_hex: /^#[0-9A-Fa-f]{6}$/.test(v.color_hex || '') ? v.color_hex.toUpperCase() : '#000000',
      price: v.price && Number(v.price) > 0 ? Number(v.price) : basePrice,
      stock: v.stock === '' ? 0 : Math.max(0, Math.trunc(Number(v.stock))),
      is_active: true,
    }));

    onSave({
      ...form,
      base_price: basePrice,
      original_price: originalPrice,
      collections: nextCollections,
      _images: cleanImages,
      _variants: cleanVariants,
    } as any);
  };

  const validImages = form._images.filter(Boolean);

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white max-w-2xl w-full my-8 max-h-[90vh] flex flex-col shadow-2xl rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-black/10">
          <h2 className="text-base font-medium">
            {initial ? 'Editar producto' : 'Nuevo producto'}
          </h2>
          <button onClick={onClose} className="p-1 rounded-lg text-black/40 hover:text-black hover:bg-black/5 transition-colors">
            <X size={18} />
          </button>
        </div>

        <div className={`p-6 overflow-y-auto space-y-5 flex-1 text-sm ${pickingTarget ? 'cursor-crosshair' : ''}`}>
          {pickingTarget && (
            <div className="sticky top-0 z-20 flex items-center justify-between gap-3 bg-black text-white px-4 py-2.5 rounded-xl shadow-lg">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-5 h-5 rounded-md border border-white/40 flex-shrink-0"
                  style={{ backgroundColor: hoverColor ?? '#000000' }}
                />
                <span className="text-xs truncate">
                  Gotero activo: desplázate hasta las fotos y haz clic sobre el color de la prenda
                  {hoverColor ? ` (${hoverColor})` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPickingTarget(null);
                  setHoverColor(null);
                }}
                className="text-xs px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 flex-shrink-0 transition-colors"
              >
                Cancelar
              </button>
            </div>
          )}

          {/* Main Info */}
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="block text-xs uppercase text-black/50 mb-1">Nombre *</label>
              <input
                type="text"
                value={form.name}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, name: e.target.value }))}
                className="w-full border border-black/20 rounded-lg px-3 py-2 text-sm outline-none focus:border-black"
                placeholder="ej: Vestido Elegance"
              />
            </div>
            <div>
              <label className="block text-xs uppercase text-black/50 mb-1">Tipo de prenda</label>
              <div className="flex gap-2">
                <select
                  value={form.type}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                    if (e.target.value === '__create_new__') {
                      setNewTypeError(null);
                      setNewTypeIsFootwear(false);
                      setNewTypeModalOpen(true);
                      return;
                    }
                    handleTypeChange(e.target.value);
                  }}
                  className="flex-1 min-w-0 border border-black/20 rounded-lg px-3 py-2 text-sm outline-none focus:border-black bg-white"
                >
                  <option value="">Seleccionar tipo...</option>
                  {garmentTypes.map(type => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                  <option value="__create_new__">+ Crear nuevo tipo...</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setNewTypeError(null);
                    setNewTypeIsFootwear(false);
                    setNewTypeModalOpen(true);
                  }}
                  className="px-3 py-2 border border-black/20 rounded-lg text-xs hover:border-black hover:bg-black/5 flex items-center gap-1 flex-shrink-0 transition-colors"
                  title="Crear nuevo tipo de prenda"
                >
                  <Plus size={14} /> Nuevo
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs uppercase text-black/50 mb-1">Marca</label>
              <input
                type="text"
                value={form.brand}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, brand: e.target.value }))}
                className="w-full border border-black/20 rounded-lg px-3 py-2 text-sm outline-none focus:border-black"
                placeholder="ej: OXMOS"
              />
            </div>
            <div>
              <label className="block text-xs uppercase text-black/50 mb-1">Género</label>
              <select
                value={form.gender}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setForm(f => ({ ...f, gender: e.target.value as any }))}
                className="w-full border border-black/20 rounded-lg px-3 py-2 text-sm outline-none focus:border-black bg-white"
              >
                {GENDERS.map((g: string) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs uppercase text-black/50 mb-1">Precio base (COP) *</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-black/40 pointer-events-none">$</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={form.base_price === '' ? '' : form.base_price.toLocaleString('es-CO')}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                    const digits = e.target.value.replace(/\D/g, '');
                    setForm(f => ({ ...f, base_price: digits === '' ? '' : Number(digits) }));
                  }}
                  placeholder="ej: 85.000"
                  className="w-full border border-black/20 rounded-lg pl-7 pr-3 py-2 text-sm outline-none focus:border-black"
                />
              </div>
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs uppercase text-black/50 mb-1">Descripción corta</label>
            <textarea
              value={form.short_description}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setForm(f => ({ ...f, short_description: e.target.value }))}
              rows={2}
              className="w-full border border-black/20 rounded-lg px-3 py-2 text-sm outline-none focus:border-black resize-none"
            />
          </div>

          {/* Details */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs uppercase text-black/50 mb-1">Material</label>
              <input
                type="text"
                value={form.material}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, material: e.target.value }))}
                className="w-full border border-black/20 rounded-lg px-3 py-2 text-sm outline-none focus:border-black"
                placeholder="ej: 100% Algodón pima"
              />
            </div>
            <div>
              <label className="block text-xs uppercase text-black/50 mb-1">Instrucciones de cuidado</label>
              <input
                type="text"
                value={form.care_instructions}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, care_instructions: e.target.value }))}
                className="w-full border border-black/20 rounded-lg px-3 py-2 text-sm outline-none focus:border-black"
                placeholder="ej: Lavar en frío"
              />
            </div>
          </div>

          {/* Fotos del producto */}
          <div className="border-t border-black/10 pt-4">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs uppercase font-medium tracking-wider text-black/70">
                Fotos del producto ({validImages.length})
              </label>
              <button
                type="button"
                onClick={() => setShowManualUrl(!showManualUrl)}
                className="text-[11px] text-black/50 hover:text-black flex items-center gap-1 transition-colors"
              >
                <Link size={12} />
                {showManualUrl ? 'Ocultar enlaces manuales' : 'Ingresar URL manual'}
              </button>
            </div>

            {/* Input file invisible */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileInputChange}
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
            />

            {/* Zona de subida (Drag & Drop + Click) */}
            <div
              onClick={() => !uploading && fileInputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all ${
                isDragging
                  ? 'border-black bg-black/5'
                  : 'border-black/20 hover:border-black bg-black/[0.01] hover:bg-black/[0.03]'
              } ${uploading ? 'pointer-events-none opacity-60' : ''}`}
            >
              <div className="flex flex-col items-center justify-center gap-2">
                {uploading ? (
                  <>
                    <Loader2 size={24} className="animate-spin text-black" />
                    <p className="text-xs font-medium text-black">Subiendo imagen(es)...</p>
                  </>
                ) : (
                  <>
                    <div className="w-10 h-10 rounded-full bg-black/5 flex items-center justify-center text-black/70">
                      <Upload size={18} />
                    </div>
                    <p className="text-xs text-black/80 font-medium">
                      Haz clic para seleccionar fotos de tu dispositivo
                    </p>
                    <p className="text-[11px] text-black/40">
                      o arrastra y suelta las fotos aquí (JPG, PNG, WEBP hasta 10MB)
                    </p>
                  </>
                )}
              </div>
            </div>

            {uploadError && (
              <p className="mt-2 text-xs text-red-600 bg-red-50 p-2 border border-red-200 rounded-lg">
                {uploadError}
              </p>
            )}

            {/* Vista previa de imágenes cargadas */}
            {validImages.length > 0 && (
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-3 mt-3">
                {validImages.map((url, i) => (
                  <div
                    key={i}
                    className={`relative group aspect-square border rounded-xl overflow-hidden bg-gray-50 shadow-sm ${
                      pickingTarget ? 'border-black ring-2 ring-black/20 cursor-crosshair' : 'border-black/10'
                    }`}
                  >
                    <img
                      src={url}
                      alt={`Foto ${i + 1}`}
                      onMouseMove={e => handlePhotoEyeDropperMove(e, url)}
                      onMouseLeave={() => pickingTarget && setHoverColor(null)}
                      onClick={e => handlePhotoEyeDropperClick(e, url)}
                      className="w-full h-full object-cover"
                    />
                    {i === 0 && (
                      <span className="absolute top-1 left-1 bg-black text-white text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-md font-medium shadow pointer-events-none">
                        Principal
                      </span>
                    )}
                    {!pickingTarget && (
                      <button
                        type="button"
                        onClick={() => removeImage(i)}
                        className="absolute top-1 right-1 w-6 h-6 bg-white/95 hover:bg-red-500 hover:text-white text-black flex items-center justify-center rounded-full shadow transition-colors"
                        title="Eliminar foto"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Input manual opcional para URLs externas */}
            {showManualUrl && (
              <div className="mt-4 pt-3 border-t border-black/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] uppercase tracking-wider text-black/40">Agregar enlace web</span>
                  <button
                    type="button"
                    onClick={() => setForm(f => ({ ...f, _images: [...f._images, ''] }))}
                    className="text-xs text-black/60 hover:text-black flex items-center gap-1"
                  >
                    <Plus size={12} /> Agregar campo de enlace
                  </button>
                </div>
                {form._images.map((url: string, i: number) => (
                  <div key={i} className="flex gap-2">
                    <input
                      type="url"
                      value={url}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                        const imgs = [...form._images];
                        imgs[i] = e.target.value;
                        setForm(f => ({ ...f, _images: imgs }));
                      }}
                      placeholder={`https://...`}
                      className="flex-1 border border-black/20 rounded-lg px-3 py-1.5 text-xs outline-none focus:border-black"
                    />
                    <button
                      type="button"
                      onClick={() => removeImage(i)}
                      className="px-2 border border-black/20 rounded-lg hover:border-black text-black/40 hover:text-black text-xs"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Variantes: Colores, Tallas y Cantidades */}
          <div className="border-t border-black/10 pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs uppercase font-medium tracking-wider text-black/70">
                Colores, tallas y cantidades disponibles ({form._variants.length})
              </label>
              {form._variants.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-black/50">Stock masivo:</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={bulkStock}
                    onChange={e => setBulkStock(e.target.value.replace(/\D/g, ''))}
                    className="w-16 border border-black/20 rounded-lg px-2 py-1 text-xs text-center outline-none focus:border-black"
                    placeholder="10"
                  />
                  <button
                    type="button"
                    onClick={applyBulkStockToAll}
                    className="px-2.5 py-1 border border-black/20 rounded-lg text-[11px] hover:border-black hover:bg-black/5 transition-colors"
                  >
                    Aplicar a todas
                  </button>
                </div>
              )}
            </div>

            {/* Selector de colores */}
            <div ref={colorSectionRef} className="space-y-2">
              <p className="text-xs text-black/50 uppercase">Colores</p>
              <div className="flex flex-wrap gap-2">
                {COLOR_OPTIONS.map(c => {
                  const active = selectedColors.some(
                    sc => sc.hex.toUpperCase() === c.hex.toUpperCase() && sc.name.toLowerCase() === c.name.toLowerCase()
                  );
                  return (
                    <button
                      key={c.hex + c.name}
                      type="button"
                      onClick={() => toggleColor(c)}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                        active
                          ? 'border-black bg-black text-white'
                          : 'border-black/20 bg-white text-black hover:border-black'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-black/20 flex-shrink-0"
                        style={{ backgroundColor: c.hex }}
                      />
                      <span>{c.name}</span>
                      {active && <Check size={12} />}
                    </button>
                  );
                })}
                {selectedColors
                  .filter(
                    sc =>
                      !COLOR_OPTIONS.some(
                        base => base.hex.toUpperCase() === sc.hex.toUpperCase() && base.name.toLowerCase() === sc.name.toLowerCase()
                      )
                  )
                  .map(sc => (
                    <button
                      key={sc.hex + sc.name}
                      type="button"
                      onClick={() => toggleColor(sc)}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-black bg-black text-white text-xs transition-colors"
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/30 flex-shrink-0"
                        style={{ backgroundColor: sc.hex }}
                      />
                      <span>{sc.name}</span>
                      <X size={12} />
                    </button>
                  ))}
              </div>

              {/* Color personalizado */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="color"
                  value={customColorHex}
                  onChange={e => setCustomColorHex(e.target.value.toUpperCase())}
                  className="w-9 h-8 p-0.5 border border-black/20 rounded-lg cursor-pointer bg-white"
                  title="Elegir color personalizado"
                />
                {validImages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPickingTarget(pickingTarget === 'custom' ? null : 'custom')}
                    className={`px-2.5 py-1.5 border rounded-lg text-xs flex items-center gap-1.5 transition-colors ${
                      pickingTarget === 'custom'
                        ? 'border-black bg-black text-white'
                        : 'border-black/20 hover:border-black hover:bg-black/5'
                    }`}
                    title="Activar gotero y desplazarse hasta las fotos"
                  >
                    <Pipette size={13} /> {pickingTarget === 'custom' ? 'Gotero activo' : 'Gotero'}
                  </button>
                )}
                <input
                  type="text"
                  value={customColorName}
                  onChange={e => setCustomColorName(e.target.value)}
                  placeholder="Otro color (ej: Vino tinto)"
                  className="flex-1 min-w-[160px] border border-black/20 rounded-lg px-3 py-1.5 text-xs outline-none focus:border-black"
                />
                <button
                  type="button"
                  onClick={handleAddCustomColor}
                  className="px-3 py-1.5 border border-black/20 rounded-lg text-xs hover:border-black hover:bg-black/5 flex items-center gap-1 transition-colors"
                >
                  <Plus size={12} /> Agregar color
                </button>
              </div>
            </div>

            {/* Selector múltiple de tallas según tipo (ropa o calzado) */}
            <div className="space-y-2.5">
              <p className="text-xs text-black/50 uppercase">
                {isFootwear ? 'Tallas de calzado (35 - 44)' : 'Tallas de ropa (XS - XXL)'}
              </p>

              <div className="flex flex-wrap gap-2">
                {availableSizeList.map(size => {
                  const isSelected = selectedSizes.includes(size);
                  return (
                    <button
                      key={size}
                      type="button"
                      onClick={() => toggleSize(size)}
                      className={`min-w-[44px] h-9 px-3 rounded-lg border text-xs font-medium transition-colors ${
                        isSelected
                          ? 'bg-black text-white border-black'
                          : 'bg-white text-black border-black/20 hover:border-black'
                      }`}
                    >
                      {size}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Lista editable de variantes por talla, color y cantidad */}
            {form._variants.length > 0 ? (
              <div className="border border-black/10 rounded-xl overflow-hidden">
                <div className="grid grid-cols-12 gap-2 bg-black/[0.03] px-3 py-2 text-[10px] uppercase tracking-wider text-black/50 border-b border-black/10">
                  <div className="col-span-2">Talla</div>
                  <div className="col-span-6">Color</div>
                  <div className="col-span-3">Cantidad</div>
                  <div className="col-span-1 text-right"></div>
                </div>
                <div className="divide-y divide-black/10 max-h-56 overflow-y-auto">
                  {form._variants.map((variant, idx) => (
                    <div key={`${variant.size}-${variant.color_hex}-${idx}`} className="grid grid-cols-12 gap-2 items-center px-3 py-2">
                      <div className="col-span-2">
                        <span className="inline-flex items-center justify-center min-w-[36px] px-2 py-1 rounded-md bg-black/5 text-xs font-medium">
                          {variant.size}
                        </span>
                      </div>
                      <div className="col-span-6 flex items-center gap-1.5">
                        <input
                          type="color"
                          value={/^#[0-9A-Fa-f]{6}$/.test(variant.color_hex) ? variant.color_hex : '#000000'}
                          onChange={e => updateVariantField(idx, { color_hex: e.target.value.toUpperCase() })}
                          className="w-7 h-7 p-0.5 border border-black/20 rounded-md cursor-pointer bg-white flex-shrink-0"
                          title="Cambiar color"
                        />
                        {validImages.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPickingTarget(
                                typeof pickingTarget === 'object' && pickingTarget?.variantIndex === idx
                                  ? null
                                  : { variantIndex: idx }
                              )
                            }
                            className={`p-1.5 border rounded-md flex-shrink-0 transition-colors ${
                              typeof pickingTarget === 'object' && pickingTarget?.variantIndex === idx
                                ? 'border-black bg-black text-white'
                                : 'border-black/20 text-black/60 hover:text-black hover:border-black'
                            }`}
                            title="Usar gotero"
                          >
                            <Pipette size={12} />
                          </button>
                        )}
                        <input
                          type="text"
                          value={variant.color_name}
                          onChange={e => updateVariantField(idx, { color_name: e.target.value })}
                          placeholder="Nombre del color"
                          className="w-full min-w-0 border border-black/20 rounded-lg px-2.5 py-1 text-xs outline-none focus:border-black"
                        />
                      </div>
                      <div className="col-span-3">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={variant.stock === '' ? '' : String(variant.stock)}
                          onChange={e => {
                            const digits = e.target.value.replace(/\D/g, '');
                            updateVariantField(idx, { stock: digits === '' ? '' : Number(digits) });
                          }}
                          placeholder="0"
                          className="w-full border border-black/20 rounded-lg px-2.5 py-1 text-xs outline-none focus:border-black"
                        />
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeVariant(idx)}
                          className="p-1 rounded-lg text-black/40 hover:text-red-600 hover:bg-red-50 transition-colors"
                          title="Quitar variante"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-black/40 bg-black/[0.02] border border-dashed border-black/15 rounded-xl px-4 py-3 text-center">
                Selecciona uno o más colores y al menos una talla arriba para configurar las cantidades disponibles.
              </p>
            )}
          </div>

          {/* Clasificación y estado */}
          <div className="border-t border-black/10 pt-4 space-y-3">
            <p className="text-xs uppercase font-medium tracking-wider text-black/70">
              Clasificación y estado
            </p>
            <div className="flex flex-wrap gap-5">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_new}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, is_new: e.target.checked }))}
                  className="w-4 h-4 accent-black"
                />
                <span className="text-sm">Nueva</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_offer}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, is_offer: e.target.checked }))}
                  className="w-4 h-4 accent-black"
                />
                <span className="text-sm">Oferta</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_featured}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, is_featured: e.target.checked }))}
                  className="w-4 h-4 accent-black"
                />
                <span className="text-sm">Destacado</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, is_active: e.target.checked }))}
                  className="w-4 h-4 accent-black"
                />
                <span className="text-sm">Activo</span>
              </label>
            </div>

            {form.is_offer && (
              <div className="max-w-xs pt-1">
                <label className="block text-xs uppercase text-black/50 mb-1">
                  Precio anterior (COP, opcional para mostrar % dcto)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-black/40 pointer-events-none">$</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={form.original_price === '' ? '' : Number(form.original_price).toLocaleString('es-CO')}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                      const digits = e.target.value.replace(/\D/g, '');
                      setForm(f => ({ ...f, original_price: digits === '' ? '' : Number(digits) }));
                    }}
                    placeholder="ej: 120.000"
                    className="w-full border border-black/20 rounded-lg pl-7 pr-3 py-2 text-sm outline-none focus:border-black"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-black/10 flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-5 py-2 border border-black/20 rounded-lg text-sm hover:border-black transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={handleSave}
            disabled={uploading}
            className="px-5 py-2 bg-black text-white rounded-lg text-sm hover:bg-black/80 transition-colors disabled:opacity-50"
          >
            {initial ? 'Guardar cambios' : 'Agregar producto'}
          </button>
        </div>
      </div>

      {/* Modal para crear un nuevo tipo de prenda */}
      {newTypeModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-black/10">
              <h3 className="text-sm font-medium">Nuevo tipo de prenda</h3>
              <button
                type="button"
                onClick={() => setNewTypeModalOpen(false)}
                className="p-1 rounded-lg text-black/40 hover:text-black hover:bg-black/5 transition-colors"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs uppercase text-black/50 mb-1">Nombre del tipo *</label>
                <input
                  type="text"
                  autoFocus
                  value={newTypeName}
                  onChange={e => {
                    setNewTypeName(e.target.value);
                    setNewTypeError(null);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCreateType();
                    }
                  }}
                  placeholder="ej: Sudadera, Tenis, Gorra"
                  className="w-full border border-black/20 rounded-lg px-3 py-2 text-sm outline-none focus:border-black"
                />
                {newTypeError && <p className="text-xs text-red-600 mt-1">{newTypeError}</p>}
              </div>
              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={newTypeIsFootwear}
                  onChange={e => setNewTypeIsFootwear(e.target.checked)}
                  className="w-4 h-4 accent-black"
                />
                <span className="text-xs text-black/80">Es calzado (usa tallas 35 - 44)</span>
              </label>
            </div>
            <div className="px-5 py-3.5 border-t border-black/10 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewTypeModalOpen(false)}
                className="px-4 py-1.5 border border-black/20 rounded-lg text-xs hover:border-black transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleCreateType}
                className="px-4 py-1.5 bg-black text-white rounded-lg text-xs hover:bg-black/80 transition-colors"
              >
                Crear tipo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
