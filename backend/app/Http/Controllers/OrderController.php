<?php

namespace App\Http\Controllers;

use App\Http\Requests\CheckoutOrderRequest;
use App\Models\Cart;
use App\Models\Order;
use App\Services\Wompi;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class OrderController extends Controller
{
    public function index()
    {
        return response()->json(['orders' => Order::with('items')->latest('id')->get()]);
    }

    public function municipalities()
    {
        return response()->json(CheckoutOrderRequest::municipalities());
    }

    public function validateDelivery(CheckoutOrderRequest $request)
    {
        return response()->noContent();
    }

    public function store(CheckoutOrderRequest $request, Wompi $wompi)
    {
        $validated = $request->validated();

        $user = $request->user();
        abort_unless($wompi->available(), 503, 'El pago en línea no está disponible.');

        return DB::transaction(function () use ($user, $validated, $wompi) {
            $user->newQuery()->whereKey($user->id)->lockForUpdate()->firstOrFail();
            $pending = Order::where('user_id', $user->id)
                ->where('payment_method', Wompi::METHOD)
                ->where('wompi_environment', $wompi->environment())
                ->where('payment_status', 'pendiente')
                ->lockForUpdate()
                ->first();

            if ($pending) {
                return response()->json([
                    'order' => $pending,
                    ...($pending->payments()->exists()
                        ? ['checkout_url' => null, 'checkout_widget' => null]
                        : $wompi->checkout($pending)),
                ]);
            }

            $delivery = $validated['delivery'];
            [$city, $department] = CheckoutOrderRequest::municipalities()[$delivery['municipality_id']];
            $destination = $city === $department ? $city : $city.', '.$department;

            $cart = Cart::where('user_id', $user->id)->where('status', 'active')->lockForUpdate()->first();
            abort_unless($cart, 422, 'El carrito está vacío.');
            $items = $cart->items()->with('product', 'productVariant')->lockForUpdate()->get();
            abort_if($items->isEmpty(), 422, 'El carrito está vacío.');

            $subtotal = $items->sum(fn ($item) => Wompi::cents($item->unit_price) * $item->quantity) / 100;
            abort_if($subtotal <= 0, 422, 'El pedido debe tener un importe mayor que cero.');

            $order = Order::create([
                'user_id' => $user->id,
                'order_number' => 'ORD-'.strtoupper(Str::random(24)),
                'status' => 'pendiente',
                'currency' => Wompi::CURRENCY,
                'customer_name' => $delivery['first_name'].' '.$delivery['last_name'],
                'customer_phone' => $delivery['phone'],
                'customer_email' => $delivery['email'],
                'shipping_address_text' => $delivery['street'].', '.$destination,
                'notes' => $validated['notes'] ?? null,
                'subtotal' => $subtotal,
                'total' => $subtotal,
                'payment_status' => 'pendiente',
                'payment_method' => Wompi::METHOD,
                'wompi_environment' => $wompi->environment(),
                'placed_at' => now(),
            ]);

            foreach ($items as $item) {
                $order->items()->create([
                    'source_cart_item_id' => $item->id,
                    'product_id' => $item->product_id,
                    'product_variant_id' => $item->product_variant_id,
                    'sku_snapshot' => $item->productVariant?->sku ?? '',
                    'product_name_snapshot' => $item->product?->name ?? '',
                    'variant_description_snapshot' => ($item->productVariant?->size ?? '').' / '.($item->productVariant?->color_name ?? ''),
                    'quantity' => $item->quantity,
                    'unit_price' => $item->unit_price,
                    'subtotal' => Wompi::cents($item->unit_price) * $item->quantity / 100,
                ]);
            }

            return response()->json([
                'order' => $order->load('items'),
                ...$wompi->checkout($order),
            ], 201);
        }, 3);
    }

    public function updateStatus(Request $request, Order $order)
    {
        $validated = $request->validate([
            'status' => 'required|in:pendiente,en_preparacion,enviado,entregado,cancelado',
        ]);

        return DB::transaction(function () use ($order, $validated) {
            $order = Order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            if ($order->payment_method === Wompi::METHOD) {
                abort_if(
                    $order->payment_status !== 'pagado' && $validated['status'] !== $order->status,
                    409,
                    'El estado de este pedido depende de la confirmación del pago en Wompi.'
                );
            } elseif ($validated['status'] === 'cancelado') {
                $order->payment_status = 'reembolsado';
            }
            $order->status = $validated['status'];
            $order->save();

            return response()->json(['order' => $order]);
        }, 3);
    }

    public function destroy(Order $order)
    {
        abort_if($order->payment_method === Wompi::METHOD, 409, 'Los pedidos de Wompi conservan su historial de pago.');
        $order->delete();

        return response()->json(['message' => 'Orden eliminada']);
    }
}
