import { useState, useMemo, useEffect } from 'react';
import type { Product, ProductVariant } from '../../../types';
import { useApp } from '../../../context/AppContext';
import {
  getProductImages,
  getProductColors,
  getProductSizes,
  getProductStockBySize,
  getProductDiscount,
  getProductCategoryLabel,
  getMinVariantPrice,
} from '../../../utils/productHelpers';

export function useProductDetail(product?: Product) {
  const { addToCart, navigate, wishlist } = useApp();

  const [selectedSize, setSelectedSize] = useState('');
  const [selectedColorHex, setSelectedColorHex] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [activeImage, setActiveImage] = useState(0);
  const [sizeError, setSizeError] = useState(false);
  const [added, setAdded] = useState(false);

  const images = useMemo(() => (product ? getProductImages(product) : []), [product]);
  const colors = useMemo(() => (product ? getProductColors(product) : []), [product]);
  const sizes = useMemo(() => (product ? getProductSizes(product) : []), [product]);
  const discount = useMemo(() => (product ? getProductDiscount(product) : 0), [product]);
  const categoryLabel = useMemo(() => (product ? getProductCategoryLabel(product) : ''), [product]);
  const minVariantPrice = useMemo(() => (product ? getMinVariantPrice(product) : 0), [product]);

  const isWishlisted = product ? wishlist.includes(product.id as number) : false;
  const currentColorHex = selectedColorHex || colors[0]?.hex || '';
  const currentColorName =
    colors.find((c: { hex: string; name: string }) => c.hex.toUpperCase() === currentColorHex.toUpperCase())?.name ||
    colors[0]?.name ||
    '';

  const stockBySize = useMemo(() => {
    if (!product) return {};
    if (colors.length > 0 && currentColorHex) {
      const forColor: Record<string, number> = {};
      product.variants?.forEach((v: ProductVariant) => {
        if ((v.color_hex || '').toUpperCase() === currentColorHex.toUpperCase()) {
          forColor[v.size] = (forColor[v.size] ?? 0) + v.stock;
        }
      });
      return forColor;
    }
    return getProductStockBySize(product);
  }, [product, colors.length, currentColorHex]);

  const availableSizes = useMemo(
    () => sizes.filter(size => (stockBySize[size] ?? 0) > 0),
    [sizes, stockBySize]
  );

  const stockForSize = selectedSize ? (stockBySize[selectedSize] ?? 0) : null;

  useEffect(() => {
    setSelectedSize('');
    setSelectedColorHex('');
    setQuantity(1);
    setActiveImage(0);
    setSizeError(false);
  }, [product?.id]);

  useEffect(() => {
    if (selectedSize && (stockBySize[selectedSize] ?? 0) <= 0) {
      setSelectedSize('');
    }
  }, [currentColorHex, selectedSize, stockBySize]);

  const selectedVariant = useMemo(() => {
    if (!product || !selectedSize) return null;

    return (
      product.variants?.find(
        (v: ProductVariant) =>
          v.size === selectedSize &&
          (!currentColorHex || (v.color_hex || '').toUpperCase() === currentColorHex.toUpperCase())
      ) ?? null
    );
  }, [product, selectedSize, currentColorHex]);

  const handleAddToCart = async () => {
    if (!product) return;
    if (!selectedSize) {
      setSizeError(true);
      return;
    }
    const variant = selectedVariant ?? product.variants?.find((v: ProductVariant) => v.size === selectedSize);
    if (!variant) return;

    setSizeError(false);
    await addToCart(product.id as number, variant.id, quantity);
    setAdded(true);
    setTimeout(() => setAdded(false), 2000);
  };

  const handleBuyNow = () => {
    if (!product) return;
    if (!selectedSize) {
      setSizeError(true);
      return;
    }
    const variant = selectedVariant ?? product.variants?.find((v: ProductVariant) => v.size === selectedSize && v.is_active);
    if (!variant) return;
    addToCart(product.id as number, variant.id, quantity);
    navigate('checkout');
  };

  const displayPrice = selectedVariant?.price ?? minVariantPrice;
  const displayOriginalPrice = selectedVariant?.compare_at_price ?? product?.original_price;

  return {
    selectedSize,
    setSelectedSize,
    selectedColorHex,
    setSelectedColorHex,
    quantity,
    setQuantity,
    activeImage,
    setActiveImage,
    sizeError,
    setSizeError,
    added,
    images,
    colors,
    sizes,
    availableSizes,
    stockBySize,
    discount,
    categoryLabel,
    isWishlisted,
    currentColorHex,
    currentColorName,
    stockForSize,
    selectedVariant,
    displayPrice,
    displayOriginalPrice,
    handleAddToCart,
    handleBuyNow,
  };
}
