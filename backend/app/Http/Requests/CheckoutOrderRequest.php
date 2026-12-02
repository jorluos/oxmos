<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class CheckoutOrderRequest extends FormRequest
{
    public static function municipalities(): array
    {
        return json_decode(file_get_contents(resource_path('checkout-municipalities.json')), true, flags: JSON_THROW_ON_ERROR);
    }

    protected function prepareForValidation(): void
    {
        $delivery = $this->input('delivery');
        $phone = is_array($delivery) ? ($delivery['phone'] ?? null) : null;
        if (is_string($phone) && preg_match('/\A\+?[0-9 ()-]+\z/', $phone)) {
            $digits = str_replace([' ', '(', ')', '-'], '', $phone);
            if (preg_match('/\A(?:\+?57)?(3[0-9]{9}|60[1245678][0-9]{7})\z/', $digits, $matches)) {
                $delivery['phone'] = '+57'.$matches[1];
                $this->merge(['delivery' => $delivery]);
            }
        }
    }

    public function rules(): array
    {
        $name = ['bail', 'required', 'string', 'max:100', 'regex:/\A\p{L}[\p{L}\p{M}]*(?:[ .’\'-]+\p{L}[\p{L}\p{M}]*)*\.?\z/u'];
        return [
            'delivery' => ['required', 'array:first_name,last_name,document,phone,email,street,municipality_id'],
            'delivery.first_name' => $name,
            'delivery.last_name' => $name,
            'delivery.document' => ['bail', 'required', 'string', 'regex:/\A(?!0+\z)[0-9]{3,10}\z/'],
            'delivery.phone' => ['bail', 'required', 'string', 'regex:/\A\+57(?:3[0-9]{9}|60[1245678][0-9]{7})\z/'],
            'delivery.email' => ['bail', 'required', 'string', 'max:254', 'regex:/\A[^\s@]+@[^\s@]+\.[^\s@]+\z/u', 'email:rfc'],
            'delivery.street' => [
                'bail', 'required', 'string', 'min:8', 'max:255',
                'regex:/\A(?=.*\p{L})(?:.*[0-9].*|(?:vereda|finca|corregimiento|caser[ií]o|sector|resguardo|inspecci[oó]n)\s+.*\p{L}.*)\z/iu',
            ],
            'delivery.municipality_id' => ['bail', 'required', 'string', 'regex:/\A[0-9]{5}\z/', Rule::in(array_keys(self::municipalities()))],
            'notes' => ['nullable', 'string', 'max:1000'],
            'payment_method' => ['required', Rule::in(['wompi'])],
        ];
    }

    public function messages(): array
    {
        return [
            'delivery.first_name.required' => 'Ingresa tus nombres.',
            'delivery.first_name.regex' => 'Ingresa tus nombres usando letras.',
            'delivery.last_name.required' => 'Ingresa tus apellidos.',
            'delivery.last_name.regex' => 'Ingresa tus apellidos usando letras.',
            'delivery.document.required' => 'Ingresa tu número de cédula.',
            'delivery.document.regex' => 'Ingresa una cédula de 3 a 10 dígitos sin puntos ni espacios.',
            'delivery.phone.required' => 'Ingresa tu teléfono.',
            'delivery.phone.regex' => 'Ingresa un celular colombiano de 10 dígitos o un fijo con indicativo.',
            'delivery.email.required' => 'Ingresa tu correo.',
            'delivery.email.email' => 'Ingresa un correo válido, por ejemplo nombre@dominio.com.',
            'delivery.email.regex' => 'Ingresa un correo válido, por ejemplo nombre@dominio.com.',
            'delivery.street.required' => 'Ingresa tu dirección de entrega.',
            'delivery.street.min' => 'Ingresa una dirección de al menos 8 caracteres.',
            'delivery.street.regex' => 'Incluye el número de la dirección o indica la vereda o finca.',
            'delivery.municipality_id.*' => 'Selecciona un municipio de entrega.',
            'notes.max' => 'Las notas pueden tener hasta 1.000 caracteres.',
            'payment_method.in' => 'Los pedidos nuevos se pagan en línea con Wompi.',
        ];
    }
}
