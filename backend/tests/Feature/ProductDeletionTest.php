<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\Role;
use App\Models\User;
use App\Models\Wishlist;
use App\Models\WishlistItem;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProductDeletionTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_can_delete_a_product_saved_in_a_wishlist(): void
    {
        $item = $this->createWishlistedProduct();
        $otherProduct = $item->product->category->products()->create([
            'name' => 'Pantalón',
            'slug' => 'pantalon',
            'base_price' => 50000,
        ]);
        $otherItem = $item->wishlist->items()->create(['product_id' => $otherProduct->id]);

        $this->deleteJson("/api/admin/products/{$item->product_id}")
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertModelMissing($item->product);
        $this->assertModelMissing($item);
        $this->assertModelExists($item->wishlist);
        $this->assertModelExists($otherItem);
    }

    public function test_failed_deletion_preserves_wishlist_items_for_a_product_in_an_order(): void
    {
        $item = $this->createWishlistedProduct();
        $order = Order::create([
            'order_number' => 'PED-001',
            'customer_name' => 'Cliente',
            'customer_phone' => '3001234567',
            'customer_email' => 'cliente@example.com',
            'shipping_address_text' => 'Bogotá',
            'subtotal' => 30000,
            'total' => 30000,
        ]);
        $orderItem = $order->items()->create([
            'product_id' => $item->product_id,
            'product_name_snapshot' => $item->product->name,
            'quantity' => 1,
            'unit_price' => 30000,
            'subtotal' => 30000,
        ]);

        $this->deleteJson("/api/admin/products/{$item->product_id}")
            ->assertJsonPath('success', false);

        $this->assertModelExists($item->product);
        $this->assertModelExists($item);
        $this->assertModelExists($orderItem);
    }

    private function createWishlistedProduct(): WishlistItem
    {
        $adminRole = Role::create(['name' => 'Administrador', 'slug' => 'admin']);
        $this->actingAs(User::factory()->create(['role_id' => $adminRole->id]));

        $wishlist = Wishlist::create(['user_id' => User::factory()->create()->id]);
        $category = Category::create(['name' => 'Ropa', 'slug' => 'ropa']);
        $product = $category->products()->create([
            'name' => 'Camiseta',
            'slug' => 'camiseta',
            'base_price' => 30000,
        ]);

        return $wishlist->items()->create(['product_id' => $product->id]);
    }
}
