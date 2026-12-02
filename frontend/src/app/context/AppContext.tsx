import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { Product, CartItem, User, Order, Page, Address, ProductVariant, Gender } from '../types';
import axios from '../../axios';
import type { CheckoutOrderPayload, WompiCheckoutDetails } from '../types';

// ============================================================
// TIPOS
// ============================================================
interface AppState {
  currentPage: Page;
  currentProductId: string | null;
  catalogGender: Gender | null;
  cart: CartItem[];                           // Ahora usa el nuevo CartItem (alineado con DB)
  wishlist: number[];                         // IDs de productos
  currentUser: User | null;
  isCartOpen: boolean;
  products: Product[];                        // Se llenan desde API
  orders: Order[];                            // Se llenan desde API
  adminLoggedIn: boolean;
  authLoading: boolean;
  loginNotice: string | null;
  darkMode: boolean;
}

interface AppContextType extends AppState {
  navigate: (page: Page, productId?: string) => void;
  setLoginNotice: (notice: string | null) => void;
  selectCatalogGender: (gender: Gender) => void;
  addToCart: (productId: number, variantId: number, quantity: number) => Promise<void>;
  removeFromCart: (itemId: number) => Promise<void>;
  updateCartQty: (itemId: number, qty: number) => Promise<void>;
  clearCart: () => Promise<void>;
  toggleWishlist: (productId: number) => Promise<void>;
  setCartOpen: (open: boolean) => void;
  setCurrentUser: (user: User | null) => void;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  register: (data: RegisterPayload) => Promise<boolean>;
  updateProfile: (updates: { first_name?: string; last_name?: string; phone?: string; address?: string }) => Promise<{ ok: boolean; message?: string }>;
  requestPasswordReset: (email: string) => Promise<{ ok: boolean; message: string }>;
  resetPassword: (payload: { token: string; email: string; password: string; password_confirmation: string }) => Promise<{ ok: boolean; message: string }>;
  adminLogin: (email: string, password: string) => Promise<boolean>;
  adminLogout: () => Promise<void>;
  addProduct: (product: any) => Promise<void>;
  updateProduct: (id: number, updates: Partial<Product>) => Promise<void>;
  deleteProduct: (id: number) => Promise<void>;
  addOrder: (payload: CheckoutOrderPayload) => Promise<{ order: Order } & WompiCheckoutDetails>;
  fetchCart: () => Promise<void>;
  fetchOrders: () => Promise<void>;
  updateOrderStatus: (id: number, status: string) => Promise<void>;
  deleteOrder: (id: number) => Promise<void>;
  getProduct: (id: string) => Product | undefined;
  toggleDarkMode: () => void;
  cartTotal: number;
  cartCount: number;
}

// Payloads auxiliares (pueden moverse a types/index.ts luego)
interface RegisterPayload {
  first_name: string;
  last_name: string;
  email: string;
  password: string;
  password_confirmation: string;
  phone?: string;
  document_number?: string;
  birth_date?: string;
}

// ============================================================
// HELPERS
// ============================================================

/** Convierte la respuesta del backend a User */
const toUser = (data: any): User => ({
  id: data.id,
  first_name: data.first_name,
  last_name: data.last_name,
  email: data.email,
  phone: data.phone ?? '',
  document_number: data.document_number ?? '',
  birth_date: data.birth_date ?? '',
  is_active: data.is_active ?? true,
  role_id: data.role_id !== undefined && data.role_id !== null ? Number(data.role_id) : undefined,
  role: data.role ?? undefined,
  addresses: data.addresses ?? [],
});

/** Determina si un usuario tiene permisos de administrador */
export const isUserAdmin = (user: User | null): boolean => {
  if (!user) return false;
  return (
    user.role_id === 1 ||
    user.role?.id === 1 ||
    user.role?.name?.toLowerCase() === 'administrador' ||
    (user as any).role?.slug === 'admin'
  );
};

// ============================================================
// CONTEXTO
// ============================================================
const AppContext = createContext<AppContextType | null>(null);

// Extrae el primer mensaje de error de validación de una respuesta 422 de Laravel
// (formato: { errors: { campo: ['mensaje1', ...] } }).
function firstValidationError(err: any): string | undefined {
  const errors = err?.response?.data?.errors as Record<string, string[]> | undefined;
  if (!errors) return undefined;
  const firstKey = Object.keys(errors)[0];
  return firstKey ? errors[firstKey]?.[0] : undefined;
}

const PATH_TO_PAGE: Record<string, Page> = {
  '/': 'landing',
  '/catalog': 'catalog',
  '/catalog-gender': 'catalog-gender',
  '/policies': 'policies',
  '/login': 'login',
  '/register': 'register',
  '/wishlist': 'wishlist',
  '/checkout': 'checkout',
  '/perfil': 'profile',
  '/profile': 'profile',
  '/forgot-password': 'forgot-password',
  '/reset-password': 'reset-password',
  '/admin': 'admin',
  '/admin/panel': 'admin',
};

const PAGE_TO_PATH: Partial<Record<Page, string>> = {
  landing: '/',
  catalog: '/catalog',
  'catalog-gender': '/catalog-gender',
  policies: '/policies',
  login: '/login',
  register: '/register',
  wishlist: '/wishlist',
  checkout: '/checkout',
  profile: '/perfil',
  'forgot-password': '/forgot-password',
  'reset-password': '/reset-password',
  'admin-login': '/login',
  admin: '/admin',
};

const getPageFromPath = (pathname: string): Page => PATH_TO_PAGE[pathname] ?? 'landing';
export function AppProvider({ children }: { children: React.ReactNode }) {
  // Estado inicial vacío (sin datos mock)
  const [state, setState] = useState<AppState>(() => ({
    currentPage: getPageFromPath(window.location.pathname),
    currentProductId: null,
    catalogGender: null,
    cart: [],
    wishlist: [],
    currentUser: null,
    isCartOpen: false,
    products: [],
    orders: [],
    adminLoggedIn: false,
    authLoading: true,
    loginNotice: null,
    darkMode: false,
  }));

  // ==========================================================
  // HELPERS: Fetch carrito, wishlist y productos desde API
  // ==========================================================
  const fetchCart = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/cart');
      setState(s => ({ ...s, cart: data.cart?.items ?? data.items ?? [] }));
    } catch {
      // No hay carrito activo o usuario no autenticado
    }
  }, []);

  const fetchWishlist = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/wishlist');
      const ids = (data.wishlist?.items ?? data.items ?? []).map(
        (item: any) => (typeof item === 'number' ? item : item.product_id)
      );
      setState(s => ({ ...s, wishlist: ids }));
    } catch {
      // No hay wishlist
    }
  }, []);

  const fetchProducts = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/products');
      // Backend responde: { success: true, data: { data: [...], meta: {...} } }
      const productsList = data.data?.data ?? data.data ?? [];
      setState(s => ({ ...s, products: productsList }));
    } catch {
      // Productos no disponibles
    }
  }, []);

  // Sincronizar clase 'dark' y fondo con el HTML/Body
  useEffect(() => {
    if (state.darkMode) {
      document.documentElement.classList.add('dark');
      document.body.style.backgroundColor = '#000000';
    } else {
      document.documentElement.classList.remove('dark');
      document.body.style.backgroundColor = '#ffffff';
    }
  }, [state.darkMode]);

  // ==========================================================
  // EFECTO INICIAL: Cargar productos públicos + sesión (usuario y admin)
  // ==========================================================
  useEffect(() => {
    let active = true;

    // Cargar productos públicos (siempre, sin importar auth)
    fetchProducts();

    // Recuperar sesión actual (usuario y rol) + carrito + wishlist
    const fetchSession = async () => {
      try {
        const { data } = await axios.get('/api/user');
        if (active && data) await fetchCart();
        if (active && data) {
          const user = toUser(data);
          const isAdmin = isUserAdmin(user);
          setState(s => ({
            ...s,
            currentUser: user,
            adminLoggedIn: isAdmin,
            authLoading: false,
          }));
          fetchWishlist();
        }
      } catch {
        if (active) {
          setState(s => ({
            ...s,
            currentUser: null,
            adminLoggedIn: false,
            authLoading: false,
          }));
        }
      }
    };

    fetchSession();

    return () => { active = false; };
  }, [fetchCart, fetchWishlist, fetchProducts]);

  // ==========================================================
  // NAVEGACIÓN (sincronizada con la URL del navegador)
  // ==========================================================
  const navigate = useCallback((page: Page, productId?: string) => {
    setState(s => ({ ...s, currentPage: page, currentProductId: productId ?? null, isCartOpen: false }));

    const path = PAGE_TO_PATH[page];
    if (path && window.location.pathname !== path) {
      window.history.pushState({ page }, '', path);
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Soporta los botones "atrás"/"adelante" del navegador y que la URL
  // (p. ej. oxmos.com/admin) siempre refleje una página válida.
  useEffect(() => {
    const onPopState = () => {
      setState(s => ({ ...s, currentPage: getPageFromPath(window.location.pathname) }));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // ==========================================================
  // CARRITO (API)
  // ==========================================================
  const addToCart = useCallback(async (productId: number, variantId: number, quantity: number) => {
    try {
      const { data } = await axios.post('/api/cart/items', {
        product_id: productId,
        product_variant_id: variantId,
        quantity,
      });
      // Reemplazar el carrito local con la respuesta del backend
      setState(s => ({
        ...s,
        cart: data.cart?.items ?? [...s.cart, data.item],
        isCartOpen: true,
      }));
    } catch (err: any) {
      console.error('Error adding to cart:', err);
      console.log(err.response);
      console.log(err.response?.data);
      console.log(err.response?.status);
    }
  }, []);

  const removeFromCart = useCallback(async (itemId: number) => {
    try {
      await axios.delete(`/api/cart/items/${itemId}`);
      setState(s => ({
        ...s,
        cart: s.cart.filter(item => item.id !== itemId),
      }));
    } catch (err) {
      console.error('Error removing from cart:', err);
    }
  }, []);

  const updateCartQty = useCallback(async (itemId: number, quantity: number) => {
    try {
      await axios.put(`/api/cart/items/${itemId}`, { quantity });
      setState(s => ({
        ...s,
        cart: s.cart.map(item =>
          item.id === itemId ? { ...item, quantity } : item
        ),
      }));
    } catch (err) {
      console.error('Error updating cart:', err);
    }
  }, []);

  const clearCart = useCallback(async () => {
    try {
      await axios.delete('/api/cart');
      setState(s => ({ ...s, cart: [] }));
    } catch (err) {
      console.error('Error clearing cart:', err);
    }
  }, []);

  // ==========================================================
  // WISHLIST (API)
  // ==========================================================
  const toggleWishlist = useCallback(async (productId: number) => {
    try {
      const isWished = state.wishlist.includes(productId);
      if (isWished) {
        await axios.delete(`/api/wishlist/${productId}`);
        setState(s => ({
          ...s,
          wishlist: s.wishlist.filter(id => id !== productId),
        }));
      } else {
        await axios.post('/api/wishlist', { product_id: productId });
        setState(s => ({
          ...s,
          wishlist: [...s.wishlist, productId],
        }));
      }
    } catch (err) {
      console.error('Error toggling wishlist:', err);
    }
  }, [state.wishlist]);

  // ==========================================================
  // UI STATE (local, no API)
  // ==========================================================
  const setCartOpen = useCallback((open: boolean) => {
    setState(s => ({ ...s, isCartOpen: open }));
  }, []);

  // ==========================================================
  // USUARIO / AUTENTICACIÓN (API real con Sanctum)
  // ==========================================================
  const setCurrentUser = useCallback((user: User | null) => {
    setState(s => ({ ...s, currentUser: user }));
  }, []);

  const setLoginNotice = useCallback((notice: string | null) => {
    setState(s => ({ ...s, loginNotice: notice }));
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<boolean> => {
    try {
      await axios.get('/sanctum/csrf-cookie');
      await axios.post('/api/login', { email, password });
      const { data } = await axios.get('/api/user');
      const user = toUser(data);
      const isAdmin = isUserAdmin(user);
      setState(s => ({
        ...s,
        currentUser: user,
        adminLoggedIn: isAdmin,
        loginNotice: null,
      }));
      fetchCart();
      fetchWishlist();
      return true;
    } catch {
      return false;
    }
  }, [fetchCart, fetchWishlist]);

  const logout = useCallback(async () => {
    try {
      await axios.post('/api/logout');
    } finally {
      setState(s => ({ ...s, currentUser: null, cart: [], wishlist: [], orders: [], adminLoggedIn: false, loginNotice: null }));
    }
  }, []);

  const register = useCallback(async (payload: RegisterPayload): Promise<boolean> => {
    try {
      await axios.get('/sanctum/csrf-cookie');
      await axios.post('/api/register', payload);
      const { data } = await axios.get('/api/user');
      setState(s => ({ ...s, currentUser: toUser(data) }));
      fetchCart();
      fetchWishlist();
      return true;
    } catch {
      return false;
    }
  }, [fetchCart, fetchWishlist]);

  // ==========================================================
  // PERFIL DE USUARIO
  // ==========================================================
  const updateProfile = useCallback(async (updates: {
    first_name?: string;
    last_name?: string;
    phone?: string;
    address?: string;
  }): Promise<{ ok: boolean; message?: string }> => {
    try {
      const { data } = await axios.put('/api/profile', updates);
      setState(s => ({ ...s, currentUser: toUser(data.data) }));
      return { ok: true };
    } catch (err: any) {
      const message = err.response?.data?.message ?? firstValidationError(err) ?? 'No se pudo actualizar el perfil.';
      return { ok: false, message };
    }
  }, []);

  // ==========================================================
  // RECUPERAR CONTRASEÑA (Laravel Password Broker vía email)
  // ==========================================================
  const requestPasswordReset = useCallback(async (email: string): Promise<{ ok: boolean; message: string }> => {
    try {
      await axios.get('/sanctum/csrf-cookie');
      const { data } = await axios.post('/api/forgot-password', { email });
      return { ok: true, message: data.status ?? 'Si el correo existe, se envió un enlace de recuperación.' };
    } catch (err: any) {
      const message = firstValidationError(err) ?? 'No se pudo enviar el enlace de recuperación.';
      return { ok: false, message };
    }
  }, []);

  const resetPassword = useCallback(async (payload: {
    token: string;
    email: string;
    password: string;
    password_confirmation: string;
  }): Promise<{ ok: boolean; message: string }> => {
    try {
      await axios.get('/sanctum/csrf-cookie');
      const { data } = await axios.post('/api/reset-password', payload);
      return { ok: true, message: data.status ?? 'Contraseña actualizada correctamente.' };
    } catch (err: any) {
      const message = firstValidationError(err) ?? 'El enlace no es válido o ya expiró.';
      return { ok: false, message };
    }
  }, []);

  // ==========================================================
  // ADMIN AUTH
  // ==========================================================
  const adminLogin = useCallback(async (email: string, password: string): Promise<boolean> => {
    return login(email, password);
  }, [login]);

  const adminLogout = useCallback(async () => {
    try {
      await axios.post('/api/logout');
    } catch {
      try {
        await axios.post('/api/admin/logout');
      } catch {
        // fallback
      }
    } finally {
      setState(s => ({ ...s, adminLoggedIn: false, currentUser: null, orders: [], loginNotice: null }));
    }
  }, [login]);

  // ==========================================================
  // PRODUCTOS (Admin API)
  // ==========================================================
  const addProduct = useCallback(async (productData: any) => {
    try {
      // Si es FormData, enviarlo directamente; si es objeto, enviar como JSON
      const { data } = productData instanceof FormData
        ? await axios.post('/api/admin/products', productData)
        : await axios.post('/api/admin/products', productData, {
          headers: { 'Content-Type': 'application/json' }
        });
      // Backend responde: { success: true, data: { id, name, variants, images, category } }
      setState(s => ({ ...s, products: [...s.products, data.data] }));
    } catch (err: any) {
      console.error('Error adding product:', err.response?.data ?? err.message);
    }
  }, []);

  const updateProduct = useCallback(async (id: number, updates: Partial<Product>) => {
    try {
      const { data } = await axios.put(`/api/admin/products/${id}`, updates);
      setState(s => ({
        ...s,
        products: s.products.map(p => (p.id === id ? { ...p, ...data.data } : p)),
      }));
    } catch (err) {
      console.error('Error updating product:', err);
    }
  }, []);

  const deleteProduct = useCallback(async (id: number) => {
    try {
      await axios.delete(`/api/admin/products/${id}`);
      setState(s => ({ ...s, products: s.products.filter(p => p.id !== id) }));
    } catch (err) {
      console.error('Error deleting product:', err);
    }
  }, []);

  // ==========================================================
  // ÓRDENES
  // ==========================================================
  const fetchOrders = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/admin/orders');
      setState(s => s.adminLoggedIn ? { ...s, orders: data.orders } : s);
    } catch (error) {
      console.error('Error al cargar los pedidos:', error);
    }
  }, []);

  const addOrder = useCallback(async (payload: CheckoutOrderPayload) => {
    const { data } = await axios.post<{ order: Order } & WompiCheckoutDetails>('/api/orders', payload);
    return data;
  }, []);

  const updateOrderStatus = useCallback(async (id: number, status: string) => {
    try {
      await axios.put(`/api/admin/orders/${id}/status`, { status });
      setState(s => ({
        ...s,
        orders: s.orders.map(o => (o.id === id ? { ...o, status: status as any } : o)),
      }));
    } catch (err) {
      console.error('Error updating order status:', err);
    }
  }, []);

  const deleteOrder = useCallback(async (id: number) => {
    try {
      await axios.delete(`/api/admin/orders/${id}`);
      setState(s => ({ ...s, orders: s.orders.filter(o => o.id !== id) }));
    } catch (err) {
      console.error('Error deleting order:', err);
    }
  }, []);

  // ==========================================================
  // GETTERS
  // ==========================================================
  const getProduct = useCallback(
    (id: string) => state.products.find(p => String(p.id) === id),
    [state.products]
  );

  const cartTotal = state.cart.reduce((total, item) => {
    return total + item.unit_price * item.quantity;
  }, 0);

  const cartCount = state.cart.reduce((sum, item) => sum + item.quantity, 0);

  const selectCatalogGender = useCallback((gender: Gender) => {
    setState(s => ({
      ...s,
      catalogGender: gender,
      currentPage: 'catalog',
      currentProductId: null,
      isCartOpen: false,
    }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const toggleDarkMode = useCallback(() => {
    setState(s => ({ ...s, darkMode: !s.darkMode }));
  }, []);

  // ==========================================================
  // PROVIDER
  // ==========================================================
  return (
    <AppContext.Provider
      value={{
        ...state,
        navigate,
        setLoginNotice,
        selectCatalogGender,
        addToCart,
        removeFromCart,
        updateCartQty,
        clearCart,
        toggleWishlist,
        setCartOpen,
        setCurrentUser,
        login,
        logout,
        register,
        updateProfile,
        requestPasswordReset,
        resetPassword,
        adminLogin,
        adminLogout,
        addProduct,
        updateProduct,
        deleteProduct,
        addOrder,
        fetchCart,
        fetchOrders,
        updateOrderStatus,
        deleteOrder,
        getProduct,
        toggleDarkMode,
        cartTotal,
        cartCount,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

