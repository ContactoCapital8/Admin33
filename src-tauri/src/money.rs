use rust_decimal::Decimal;

use crate::error::{AppError, AppResult};

/// Convierte un monto en centavos enteros (`i64`) a `Decimal` exacto (escala 2) sin usar punto flotante.
pub fn centavos_a_decimal(centavos: i64) -> Decimal {
    Decimal::new(centavos, 2)
}

/// Convierte un `Decimal` a centavos enteros (`i64`) usando redondeo bancario/mitad a par (MidpointNearestEven).
pub fn decimal_a_centavos(monto: Decimal) -> Option<i64> {
    let escalado = (monto * Decimal::new(100, 0)).round();
    i64::try_from(escalado).ok()
}

/// Parsea una cadena decimal positiva o cero (ej. `"$1,250.50"`, `"1250"`, `"1.5"`)
/// a entero escalado por 100 (centavos o centésimas) sin utilizar punto flotante.
pub fn parse_escalado_100(raw: &str, campo: &str) -> AppResult<i64> {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| !matches!(c, '$' | ',' | ' '))
        .collect();

    if cleaned.is_empty() {
        return Err(AppError::Validacion(format!(
            "El campo '{campo}' no puede estar vacío"
        )));
    }

    let dec = cleaned.parse::<Decimal>().map_err(|_| {
        AppError::Validacion(format!(
            "El campo '{campo}' debe ser numérico válido (recibido: '{raw}')"
        ))
    })?;

    if dec.is_sign_negative() {
        return Err(AppError::Validacion(format!(
            "El campo '{campo}' no puede ser negativo"
        )));
    }

    decimal_a_centavos(dec).ok_or_else(|| {
        AppError::Validacion(format!("Desbordamiento numérico en '{campo}'"))
    })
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
        assert_eq!(parse_escalado_100("$1,250.50", "monto").unwrap(), 125_050);
        assert_eq!(parse_escalado_100("1.5", "cantidad").unwrap(), 150);
        assert!(parse_escalado_100("-10", "monto").is_err());
    }
}
