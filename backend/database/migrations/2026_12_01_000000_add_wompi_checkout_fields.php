<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->string('wompi_environment', 4)->nullable();
        });
        Schema::table('order_items', function (Blueprint $table) {
            $table->unsignedBigInteger('source_cart_item_id')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('order_items', function (Blueprint $table) {
            $table->dropColumn('source_cart_item_id');
        });
        Schema::table('orders', function (Blueprint $table) {
            $table->dropColumn('wompi_environment');
        });
    }
};
