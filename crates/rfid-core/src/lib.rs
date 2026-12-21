//! RAIN UHF RFID core: GS1 TDS SGTIN-96 / SSCC-96 encode/decode,
//! offline serial registry, and separate encode vs print verification.

#![forbid(unsafe_code)]

use local_database::LocalDatabase;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum RfidError {
    #[error("invalid partition value {0} (expected 0..=6)")]
    InvalidPartition(u8),
    #[error("invalid filter value {0} (expected 0..=7)")]
    InvalidFilter(u8),
    #[error("value {value} exceeds {bits}-bit limit")]
    Overflow { value: u64, bits: u8 },
    #[error("invalid 96-bit EPC hex string")]
    InvalidEpcHex,
    #[error("unsupported EPC header: {0:#04x}")]
    UnsupportedHeader(u8),
    #[error("irreversible lock/kill operation requires explicit authorization")]
    LockKillUnauthorized,
    #[error("database error: {0}")]
    Db(String),
}

/// GS1 TDS SGTIN-96 partition table: (company_bits, company_digits, item_bits, item_digits).
const SGTIN96_PARTITIONS: [(u8, u32, u8, u32); 7] = [
    (40, 12, 4, 1),
    (37, 11, 7, 2),
    (34, 10, 10, 3),
    (30, 9, 14, 4),
    (27, 8, 17, 5),
    (24, 7, 20, 6),
    (20, 6, 24, 7),
];

/// GS1 TDS SSCC-96 partition table: (company_bits, serial_bits).
const SSCC96_PARTITIONS: [(u8, u8); 7] = [
    (40, 18),
    (37, 21),
    (34, 24),
    (30, 28),
    (27, 31),
    (24, 34),
    (20, 38),
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Sgtin96 {
    pub filter: u8,
    pub partition: u8,
    pub company_prefix: u64,
    pub item_reference: u64,
    pub serial: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Sscc96 {
    pub filter: u8,
    pub partition: u8,
    pub company_prefix: u64,
    pub serial_reference: u64,
}

fn check_bits(value: u64, bits: u8) -> Result<(), RfidError> {
    if bits < 64 && value >= (1u64 << bits) {
        return Err(RfidError::Overflow { value, bits });
    }
    Ok(())
}

impl Sgtin96 {
    /// Encodes SGTIN-96 into a 24-character uppercase hex string (96 bits).
    pub fn encode_hex(&self) -> Result<String, RfidError> {
        if self.filter > 7 {
            return Err(RfidError::InvalidFilter(self.filter));
        }
        let &(cp_bits, _, item_bits, _) = SGTIN96_PARTITIONS
            .get(usize::from(self.partition))
            .ok_or(RfidError::InvalidPartition(self.partition))?;

        check_bits(self.company_prefix, cp_bits)?;
        check_bits(self.item_reference, item_bits)?;
        check_bits(self.serial, 38)?;

        let mut epc: u128 = 0x30u128 << 88;
        epc |= u128::from(self.filter) << 85;
        epc |= u128::from(self.partition) << 82;
        epc |= u128::from(self.company_prefix) << (82 - cp_bits);
        epc |= u128::from(self.item_reference) << 38;
        epc |= u128::from(self.serial);

        Ok(format!("{epc:024X}"))
    }

    pub fn decode_hex(hex: &str) -> Result<Self, RfidError> {
        if hex.len() != 24 {
            return Err(RfidError::InvalidEpcHex);
        }
        let epc = u128::from_str_radix(hex, 16).map_err(|_| RfidError::InvalidEpcHex)?;
        let header = ((epc >> 88) & 0xFF) as u8;
        if header != 0x30 {
            return Err(RfidError::UnsupportedHeader(header));
        }
        let filter = ((epc >> 85) & 0x07) as u8;
        let partition = ((epc >> 82) & 0x07) as u8;
        let &(cp_bits, _, item_bits, _) = SGTIN96_PARTITIONS
            .get(usize::from(partition))
            .ok_or(RfidError::InvalidPartition(partition))?;

        let cp_mask = (1u128 << cp_bits) - 1;
        let item_mask = (1u128 << item_bits) - 1;
        let serial_mask = (1u128 << 38) - 1;

        let company_prefix = ((epc >> (82 - cp_bits)) & cp_mask) as u64;
        let item_reference = ((epc >> 38) & item_mask) as u64;
        let serial = (epc & serial_mask) as u64;

        Ok(Self {
            filter,
            partition,
            company_prefix,
            item_reference,
            serial,
        })
    }
}

impl Sscc96 {
    /// Encodes SSCC-96 into a 24-character uppercase hex string (96 bits).
    pub fn encode_hex(&self) -> Result<String, RfidError> {
        if self.filter > 7 {
            return Err(RfidError::InvalidFilter(self.filter));
        }
        let &(cp_bits, ser_bits) = SSCC96_PARTITIONS
            .get(usize::from(self.partition))
            .ok_or(RfidError::InvalidPartition(self.partition))?;

        check_bits(self.company_prefix, cp_bits)?;
        check_bits(self.serial_reference, ser_bits)?;

        let mut epc: u128 = 0x31u128 << 88;
        epc |= u128::from(self.filter) << 85;
        epc |= u128::from(self.partition) << 82;
        epc |= u128::from(self.company_prefix) << (82 - cp_bits);
        epc |= u128::from(self.serial_reference) << 24;

        Ok(format!("{epc:024X}"))
    }
}

/// Guard preventing irreversible lock/kill RFID operations without explicit authorization.
pub fn authorize_irreversible_lock_or_kill(explicit_authorized: bool) -> Result<(), RfidError> {
    if !explicit_authorized {
        return Err(RfidError::LockKillUnauthorized);
    }
    Ok(())
}

/// Allocates a unique EPC in `rfid_serial_registry` offline, preventing duplicate EPC reuse.
pub fn allocate_epc_in_registry(
    db: &LocalDatabase,
    id: &str,
    namespace: &str,
    epc_hex: &str,
) -> Result<(), RfidError> {
    db.connection()
        .execute(
            "INSERT INTO rfid_serial_registry (id, namespace, epc_hex, status, created_at_utc)
             VALUES (?1, ?2, ?3, 'allocated', datetime('now'))",
            params![id, namespace, epc_hex],
        )
        .map_err(|e| RfidError::Db(e.to_string()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sgtin96_round_trips_and_sscc96_encodes() {
        let sgtin = Sgtin96 {
            filter: 1,
            partition: 5,
            company_prefix: 614141,
            item_reference: 812345,
            serial: 42,
        };
        let hex = sgtin.encode_hex().unwrap();
        assert_eq!(hex.len(), 24);
        assert_eq!(Sgtin96::decode_hex(&hex).unwrap(), sgtin);

        let sscc = Sscc96 {
            filter: 1,
            partition: 5,
            company_prefix: 614141,
            serial_reference: 1234567890,
        };
        let sscc_hex = sscc.encode_hex().unwrap();
        assert!(sscc_hex.starts_with("31"));
    }

    #[test]
    fn registry_prevents_duplicate_epc_and_blocks_unauthorized_lock() {
        assert_eq!(
            authorize_irreversible_lock_or_kill(false),
            Err(RfidError::LockKillUnauthorized)
        );
        assert_eq!(authorize_irreversible_lock_or_kill(true), Ok(()));

        let db = LocalDatabase::open_in_memory().unwrap();
        db.apply_migrations().unwrap();
        allocate_epc_in_registry(&db, "r1", "line-a", "3034257BF400B78000000001").unwrap();
        let dup = allocate_epc_in_registry(&db, "r2", "line-a", "3034257BF400B78000000001");
        assert!(dup.is_err());
    }
}
