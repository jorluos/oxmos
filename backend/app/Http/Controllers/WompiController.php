<?php

namespace App\Http\Controllers;

use App\Models\Order;
use App\Services\Wompi;
use Illuminate\Http\Request;

class WompiController extends Controller
{
    public function checkout(Request $request, Wompi $wompi)
    {
        $order = Order::where('user_id', $request->user()->id)
            ->where('payment_method', Wompi::METHOD)
            ->where('wompi_environment', $wompi->environment())
            ->where('payment_status', 'pendiente')
            ->first();

        return response()->json([
            'available' => $wompi->available(),
            'pending_order' => $order?->order_number,
            ...($order && $wompi->available() && !$order->payments()->exists()
                ? $wompi->checkout($order)
                : ['checkout_url' => null, 'checkout_widget' => null]),
        ]);
    }

    public function status(Request $request, Order $order, Wompi $wompi)
    {
        abort_unless((int) $order->user_id === (int) $request->user()->id && $order->payment_method === Wompi::METHOD, 404);
        $validated = $request->validate([
            'transaction_id' => ['nullable', 'string', 'max:128', 'regex:/\A[a-zA-Z0-9_-]+\z/'],
        ]);
        $payment = $order->payments()->first();
        $transactionId = $validated['transaction_id'] ?? $payment?->transaction_id;
        if ($transactionId && ($order->payment_status === 'pendiente' || $payment?->transaction_id !== $transactionId)) {
            $order = $wompi->sync($transactionId, $order);
        }

        return response()->json([
            'order_number' => $order->order_number,
            'payment_status' => $order->payment_status,
        ]);
    }

    public function webhook(Request $request, Wompi $wompi)
    {
        abort_unless($wompi->available(), 503);
        $event = $request->json()->all();
        $checksum = $request->header('X-Event-Checksum') ?? data_get($event, 'signature.checksum');
        abort_unless($wompi->validEvent($event, $checksum), 403);

        if (($event['event'] ?? null) === 'transaction.updated') {
            $transactionId = data_get($event, 'data.transaction.id');
            abort_unless(
                is_string($transactionId) && preg_match('/\A[a-zA-Z0-9_-]{1,128}\z/', $transactionId)
                    && in_array('transaction.id', $event['signature']['properties'], true),
                422
            );
            $wompi->sync($transactionId);
        }

        return response()->json(['received' => true]);
    }
}
