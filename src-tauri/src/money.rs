use rust_decimal::Decimal;

/// Convierte un monto en centavos enteros (`i64`) a `Decimal` exacto (escala 2) sin usar punto flotante.
pub fn centavos_a_decimal(centavos: i64) -> Decimal {
    Decimal::new(centavos, 2)
}

/// Convierte un `Decimal` a centavos enteros (`i64`) usando redondeo bancario/mitad a par (MidpointNearestEven).
pub fn decimal_a_centavos(monto: Decimal) -> Option<i64> {
    let escalado = (monto * Decimal::new(100, 0)).round();
    i64::try_from(escalado).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal::Decimal;
    use std::str::FromStr;

    #[test]
    fn conversion_centavos_decimal_exacta() {
        assert_eq!(centavos_a_decimal(450_025).to_string(), "4500.25");
        assert_eq!(
            decimal_a_centavos(Decimal::from_str("4500.25").unwrap()),
            Some(450_025)
        );
        assert_eq!(
            decimal_a_centavos(Decimal::from_str("1234.565").unwrap()),
            Some(123_456)
        );
        assert_eq!(
            decimal_a_centavos(Decimal::from_str("1234.575").unwrap()),
            Some(123_458)
        );
    }
}
