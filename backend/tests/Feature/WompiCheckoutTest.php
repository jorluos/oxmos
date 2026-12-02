<?php

namespace Tests\Feature;

use App\Models\Cart;
use App\Models\Category;
use App\Models\Order;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class WompiCheckoutTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'app.frontend_url' => 'https://tienda.example',
            'services.wompi.public_key' => 'pub_test_example',
            'services.wompi.private_key' => 'prv_test_example',
            'services.wompi.integrity_secret' => 'test_integrity_example',
            'services.wompi.events_secret' => 'test_events_example',
        ]);
        Http::preventStrayRequests();
    }

    public function test_checkout_uses_the_server_total_and_reuses_a_pending_order(): void
    {
        [$customer, $item] = $this->customerWithCart();
        $this->actingAs($customer);
        $response = $this->placeOrder()->assertCreated()
            ->assertJsonPath('order.currency', 'COP')
            ->assertJsonPath('order.shipping_address_text', 'Calle 12 # 34-56, BOGOTÁ, D.C.')
            ->assertJsonPath('order.customer_phone', '+573001234567')
            ->assertJsonPath('order.payment_status', 'pendiente');

        $reference = $response->json('order.order_number');
        $url = $response->json('checkout_url');
        $this->assertSame('checkout.wompi.co', parse_url($url, PHP_URL_HOST));
        parse_str(parse_url($url, PHP_URL_QUERY), $query);
        $this->assertSame('5990100', $query['amount-in-cents']);
        $this->assertSame($reference, $query['reference']);
        $this->assertSame('https://tienda.example/checkout?wompi_order='.$reference, $query['redirect-url']);
        $this->assertSame(
            hash('sha256', $reference.'5990100COPtest_integrity_example'),
            $query['signature:integrity']
        );
        $this->placeOrder()->assertOk()->assertJsonPath('checkout_url', $url);
        $this->getJson('/api/payments/wompi/checkout')->assertJsonPath('pending_order', $reference);
        $this->assertDatabaseCount('orders', 1);
        $this->assertModelExists($item);
    }

    public function test_local_sandbox_resumes_in_the_widget_without_a_local_redirect(): void
    {
        config(['app.frontend_url' => 'http://localhost:5173']);
        [$customer] = $this->customerWithCart();
        $response = $this->actingAs($customer)->placeOrder()->assertCreated()
            ->assertJsonPath('checkout_url', null)
            ->assertJsonPath('checkout_widget.amountInCents', 5990100)
            ->assertJsonPath('checkout_widget.bootstrapTransport', 'postmessage')
            ->assertJsonMissingPath('checkout_widget.redirectUrl');

        $reference = $response->json('order.order_number');
        $response->assertJsonPath('checkout_widget.reference', $reference)
            ->assertJsonPath('checkout_widget.signature.integrity', hash('sha256', $reference.'5990100COPtest_integrity_example'));
        $this->getJson('/api/payments/wompi/checkout')->assertOk()
            ->assertJsonPath('pending_order', $reference)
            ->assertJsonPath('checkout_widget', $response->json('checkout_widget'));
    }

    public function test_approved_event_is_verified_and_duplicate_delivery_cannot_remove_more_items(): void
    {
        [$customer, $item] = $this->customerWithCart();
        $reference = $this->actingAs($customer)->placeOrder()->assertCreated()->json('order.order_number');
        $item->update(['quantity' => 3]);
        $transaction = $this->transaction($reference, 'APPROVED');
        Http::fake(['sandbox.wompi.co/*' => Http::response(['data' => $transaction])]);
        $event = $this->event($transaction);

        $this->postJson('/api/payments/wompi/webhook', $event)->assertOk();
        $this->postJson('/api/payments/wompi/webhook', $event)->assertOk();
        Http::assertSent(fn (Request $request) => $request->hasHeader('Authorization', 'Bearer prv_test_example'));
        $this->assertDatabaseHas('orders', ['order_number' => $reference, 'payment_status' => 'pagado']);
        $this->assertDatabaseCount('payments', 1);
        $this->assertSame(1, $item->fresh()->quantity);
    }

    public function test_declined_transaction_keeps_the_cart_and_allows_a_new_checkout(): void
    {
        [$customer, $item] = $this->customerWithCart();
        $reference = $this->actingAs($customer)->placeOrder()->assertCreated()->json('order.order_number');
        $transaction = $this->transaction($reference, 'DECLINED');
        Http::fake(['sandbox.wompi.co/*' => Http::response(['data' => $transaction])]);

        $this->postJson('/api/payments/wompi/orders/'.$reference, ['transaction_id' => $transaction['id']])
            ->assertOk()->assertJsonPath('payment_status', 'fallido');
        $this->assertSame('cancelado', Order::where('order_number', $reference)->firstOrFail()->status);
        $this->assertSame(2, $item->fresh()->quantity);
        $this->assertNotSame($reference, $this->placeOrder()->assertCreated()->json('order.order_number'));
    }

    public function test_pending_payment_can_be_checked_again_and_later_voided(): void
    {
        [$customer, $item] = $this->customerWithCart();
        $reference = $this->actingAs($customer)->placeOrder()->assertCreated()->json('order.order_number');
        $pending = $this->transaction($reference, 'PENDING');
        $approved = $this->transaction($reference, 'APPROVED');
        $voided = $this->transaction($reference, 'VOIDED');
        Http::fake(['sandbox.wompi.co/*' => Http::sequence()
            ->push(['data' => $pending])
            ->push(['data' => $approved])
            ->push(['data' => $voided])]);

        $url = '/api/payments/wompi/orders/'.$reference;
        $this->postJson($url, ['transaction_id' => $pending['id']])->assertOk()
            ->assertJsonPath('payment_status', 'pendiente');
        $this->getJson('/api/payments/wompi/checkout')->assertJsonPath('checkout_url', null);
        $this->assertModelExists($item);

        $this->postJson($url)->assertOk()->assertJsonPath('payment_status', 'pagado');
        $this->assertModelMissing($item);

        $event = $this->event($voided);
        $checksum = $event['signature']['checksum'];
        unset($event['signature']['checksum']);
        $this->postJson('/api/payments/wompi/webhook', $event, ['X-Event-Checksum' => $checksum])->assertOk();
        $this->assertDatabaseHas('orders', ['order_number' => $reference, 'payment_status' => 'anulado']);
        $this->assertDatabaseCount('payments', 1);
    }

    public function test_untrusted_requests_and_mismatched_amount_cannot_complete_the_order(): void
    {
        [$customer, $item] = $this->customerWithCart();
        $reference = $this->actingAs($customer)->placeOrder()->assertCreated()->json('order.order_number');
        $transaction = $this->transaction($reference, 'APPROVED');
        $event = $this->event($transaction);
        $event['signature']['checksum'] = str_repeat('0', 64);
        $this->postJson('/api/payments/wompi/webhook', $event)->assertForbidden();

        $this->actingAs(User::factory()->create())->postJson('/api/payments/wompi/orders/'.$reference, [
            'transaction_id' => $transaction['id'],
        ])->assertNotFound();
        Http::assertNothingSent();

        $transaction['amount_in_cents']--;
        Http::fake(['sandbox.wompi.co/*' => Http::response(['data' => $transaction])]);
        $this->postJson('/api/payments/wompi/webhook', $this->event($transaction))->assertUnprocessable();
        $this->assertDatabaseHas('orders', ['order_number' => $reference, 'payment_status' => 'pendiente']);
        $this->assertDatabaseCount('payments', 0);
        $this->assertModelExists($item);
    }

    public function test_pay_on_delivery_is_rejected_and_the_cart_is_retained(): void
    {
        config(['services.wompi.public_key' => null]);
        [$customer, $item] = $this->customerWithCart();

        $this->actingAs($customer)->getJson('/api/payments/wompi/checkout')->assertJsonPath('available', false);
        $this->placeOrder('efectivo')->assertUnprocessable()->assertJsonValidationErrors('payment_method');
        $this->placeOrder()->assertServiceUnavailable();
        $this->assertModelExists($item);
        $this->assertDatabaseCount('orders', 0);
        Http::assertNothingSent();
    }

    public function test_both_checkout_steps_reject_invalid_delivery_details(): void
    {
        [$customer, $item] = $this->customerWithCart();
        $this->actingAs($customer);
        $invalid = $this->orderPayload();
        $invalid['delivery'] = [
            'first_name' => 'Nombre 123',
            'last_name' => '',
            'document' => '000000',
            'email' => 'cliente@',
            'phone' => '987654',
            'street' => 'asdasdasda',
            'municipality_id' => '99999',
        ];
        $invalid['notes'] = str_repeat('a', 1001);

        foreach (['/api/checkout/validate-delivery', '/api/orders'] as $url) {
            $this->postJson($url, $invalid)->assertUnprocessable()->assertJsonValidationErrors([
                'delivery.first_name', 'delivery.last_name', 'delivery.document', 'delivery.email',
                'delivery.phone', 'delivery.street', 'delivery.municipality_id', 'notes',
            ]);
        }
        $this->assertDatabaseCount('orders', 0);
        $this->assertModelExists($item);
        Http::assertNothingSent();
    }

    public function test_preview_accepts_a_rural_address_and_official_municipality_without_placing_an_order(): void
    {
        [$customer] = $this->customerWithCart();
        $this->actingAs($customer);
        $this->getJson('/api/checkout/municipalities')->assertOk()->assertJsonPath('05001.0', 'MEDELLÍN');
        $payload = $this->orderPayload();
        $payload['delivery']['street'] = 'Vereda El Rosario, finca Los Pinos';
        $payload['delivery']['phone'] = '(604) 444-0000';
        $payload['delivery']['municipality_id'] = '05001';
        $this->postJson('/api/checkout/validate-delivery', $payload)->assertNoContent();
        $this->assertDatabaseCount('orders', 0);
        Http::assertNothingSent();
    }

    private function customerWithCart(): array
    {
        $customer = User::factory()->create();
        $category = Category::create(['name' => 'Ropa', 'slug' => 'ropa']);
        $product = $category->products()->create(['name' => 'Camiseta', 'slug' => 'camiseta', 'base_price' => 29950.50]);
        $variant = $product->variants()->create([
            'sku' => 'CAM-M',
            'size' => 'M',
            'color_name' => 'Negro',
            'price' => 29950.50,
            'stock' => 10,
        ]);
        $cart = Cart::create(['user_id' => $customer->id, 'status' => 'active']);
        $item = $cart->items()->create([
            'product_id' => $product->id,
            'product_variant_id' => $variant->id,
            'quantity' => 2,
            'unit_price' => $variant->price,
        ]);

        return [$customer, $item];
    }

    private function placeOrder(string $method = 'wompi')
    {
        return $this->postJson('/api/orders', $this->orderPayload($method));
    }

    private function orderPayload(string $method = 'wompi'): array
    {
        return [
            'payment_method' => $method,
            'total' => 1,
            'delivery' => [
                'first_name' => 'María José',
                'last_name' => "D'Ávila",
                'document' => '1234567890',
                'email' => 'cliente@example.com',
                'phone' => '+57 300 123-4567',
                'street' => 'Calle 12 # 34-56',
                'municipality_id' => '11001',
            ],
        ];
    }

    private function transaction(string $reference, string $status): array
    {
        return [
            'id' => '123-456-789',
            'reference' => $reference,
            'amount_in_cents' => 5990100,
            'currency' => 'COP',
            'status' => $status,
        ];
    }

    private function event(array $transaction): array
    {
        $timestamp = 1785686400;
        $checksum = hash('sha256', $transaction['id'].$transaction['status'].$transaction['amount_in_cents'].$timestamp.'test_events_example');

        return [
            'event' => 'transaction.updated',
            'environment' => 'test',
            'data' => ['transaction' => $transaction],
            'signature' => [
                'properties' => ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'],
                'checksum' => strtoupper($checksum),
            ],
            'timestamp' => $timestamp,
        ];
    }
}
