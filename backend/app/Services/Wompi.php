<?php

namespace App\Services;

use App\Models\CartItem;
use App\Models\Order;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

class Wompi
{
    public const METHOD = 'wompi';
    public const CURRENCY = 'COP';

    public function available(): bool
    {
        $environment = $this->environment();

        return str_starts_with((string) config('services.wompi.public_key'), "pub_{$environment}_")
            && str_starts_with((string) config('services.wompi.private_key'), "prv_{$environment}_")
            && str_starts_with((string) config('services.wompi.integrity_secret'), "{$environment}_integrity_")
            && str_starts_with((string) config('services.wompi.events_secret'), "{$environment}_events_");
    }

    public function environment(): string
    {
        return str_starts_with((string) config('services.wompi.public_key'), 'pub_prod_') ? 'prod' : 'test';
    }

    public static function cents(string $amount): int
    {
        return (int) str_replace('.', '', $amount);
    }

    public function checkout(Order $order): array
    {
        abort_unless($this->available() && $order->wompi_environment === $this->environment(), 503, 'El pago en línea no está disponible.');

        $reference = $order->order_number;
        $amount = self::cents($order->total);
        $signature = hash('sha256', $reference.$amount.$order->currency.config('services.wompi.integrity_secret'));
        $frontend = rtrim(config('app.frontend_url'), '/');
        $publicKey = config('services.wompi.public_key');
        if ($this->environment() === 'test' && in_array(parse_url($frontend, PHP_URL_HOST), ['localhost', '127.0.0.1', '[::1]'], true)) {
            return [
                'checkout_url' => null,
                'checkout_widget' => [
                    'publicKey' => $publicKey,
                    'currency' => $order->currency,
                    'amountInCents' => $amount,
                    'reference' => $reference,
                    'signature' => ['integrity' => $signature],
                    'bootstrapTransport' => 'postmessage',
                ],
            ];
        }

        $checkoutUrl = 'https://checkout.wompi.co/p/?'.http_build_query([
            'public-key' => $publicKey,
            'currency' => $order->currency,
            'amount-in-cents' => $amount,
            'reference' => $reference,
            'signature:integrity' => $signature,
            'redirect-url' => $frontend.'/checkout?'.http_build_query(['wompi_order' => $reference]),
        ], '', '&', PHP_QUERY_RFC3986);

        return ['checkout_url' => $checkoutUrl, 'checkout_widget' => null];
    }

    public function validEvent(array $event, mixed $checksum): bool
    {
        if (!$this->available() || ($event['environment'] ?? null) !== $this->environment()) {
            return false;
        }

        $properties = data_get($event, 'signature.properties');
        $timestamp = $event['timestamp'] ?? null;
        if (!is_array($properties) || $properties === [] || !is_int($timestamp) || !is_string($checksum)) {
            return false;
        }

        $signedValues = '';
        foreach ($properties as $path) {
            if (!is_string($path)) {
                return false;
            }
            $value = data_get($event['data'] ?? [], $path);
            if (!is_string($value) && !is_int($value)) {
                return false;
            }
            $signedValues .= $value;
        }

        return hash_equals(
            hash('sha256', $signedValues.$timestamp.config('services.wompi.events_secret')),
            strtolower($checksum)
        );
    }

    public function sync(string $transactionId, ?Order $expectedOrder = null): ?Order
    {
        abort_unless($this->available(), 503, 'El pago en línea no está disponible.');

        $host = $this->environment() === 'prod' ? 'production' : 'sandbox';
        try {
            $response = Http::acceptJson()
                ->withToken(config('services.wompi.private_key'))
                ->withOptions(['verify' => config('services.wompi.ca_bundle') ?: true])
                ->withoutRedirecting()
                ->timeout(8)
                ->get("https://{$host}.wompi.co/v1/transactions/".rawurlencode($transactionId));
        } catch (ConnectionException) {
            abort(503, 'No se pudo consultar el pago en Wompi.');
        }

        if ($response->notFound() && $expectedOrder) {
            abort(422, 'La transacción indicada no está disponible en Wompi.');
        }
        abort_unless($response->successful(), 503, 'No se pudo consultar el pago en Wompi.');

        $transaction = $response->json('data');
        $reference = $transaction['reference'] ?? null;
        $status = $transaction['status'] ?? null;
        $paymentStatus = match ($status) {
            'PENDING' => 'pendiente',
            'APPROVED' => 'pagado',
            'DECLINED', 'ERROR' => 'fallido',
            'VOIDED' => 'anulado',
            default => null,
        };
        abort_unless(
            ($transaction['id'] ?? null) === $transactionId && is_string($reference) && $paymentStatus !== null,
            503,
            'Wompi devolvió un estado de transacción no reconocido.'
        );

        if ($expectedOrder) {
            abort_unless(
                $expectedOrder->wompi_environment === $this->environment() && $expectedOrder->order_number === $reference,
                422,
                'La transacción no corresponde a este pedido.'
            );
        }

        return DB::transaction(function () use ($reference, $transaction, $transactionId, $status, $paymentStatus) {
            $order = Order::where('order_number', $reference)
                ->where('payment_method', self::METHOD)
                ->where('wompi_environment', $this->environment())
                ->lockForUpdate()
                ->first();
            if (!$order) {
                return null;
            }

            abort_unless(
                ($transaction['currency'] ?? null) === $order->currency
                    && ($transaction['amount_in_cents'] ?? null) === self::cents($order->total),
                422,
                'El monto o la moneda del pago no coincide con el pedido.'
            );

            $payment = $order->payments()->where('provider', self::METHOD)->first();
            abort_if($payment?->transaction_id && $payment->transaction_id !== $transactionId, 409, 'El pedido ya está asociado a otra transacción.');

            // Un resultado atrasado puede llegar después de un estado final.
            if ($order->payment_status !== 'pendiente' && !($order->payment_status === 'pagado' && $status === 'VOIDED')) {
                return $order;
            }

            $payment ??= $order->payments()->make([
                'method' => self::METHOD,
                'provider' => self::METHOD,
                'amount' => $order->total,
                'currency' => $order->currency,
            ]);
            $payment->fill([
                'transaction_id' => $transactionId,
                'status' => $paymentStatus,
                'paid_at' => $status === 'APPROVED' ? now() : $payment->paid_at,
            ])->save();
            $order->payment_status = $paymentStatus;
            if ($status === 'APPROVED') {
                $order->placed_at = now();
                $this->removePurchasedItems($order);
            } elseif ($paymentStatus !== 'pendiente' && $order->status === 'pendiente') {
                $order->status = 'cancelado';
            }
            $order->save();

            return $order;
        }, 3);
    }

    private function removePurchasedItems(Order $order): void
    {
        foreach ($order->items()->orderBy('source_cart_item_id')->get() as $item) {
            if (!$item->source_cart_item_id) {
                continue;
            }

            $cartItem = CartItem::lockForUpdate()->find($item->source_cart_item_id);
            if (!$cartItem) {
                continue;
            }

            if ($cartItem->quantity > $item->quantity) {
                $cartItem->decrement('quantity', $item->quantity);
            } else {
                $cartItem->delete();
            }
        }
    }
}
