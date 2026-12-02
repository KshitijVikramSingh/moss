use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SnapshotData {
    U8(u8),
    VecU8(Vec<u8>),
    Text(String),
}

pub type Snapshot = HashMap<String, SnapshotData>;

pub struct SnapshotLogger {
    pub snapshots: Vec<Snapshot>,
    pub cycle_count: u64,
}

impl From<u8> for SnapshotData {
    fn from(v: u8) -> Self {
        SnapshotData::U8(v)
    }
}

impl From<Vec<u8>> for SnapshotData {
    fn from(v: Vec<u8>) -> Self {
        SnapshotData::VecU8(v)
    }
}

impl From<&str> for SnapshotData {
    fn from(v: &str) -> Self {
        SnapshotData::Text(v.to_string())
    }
}

impl From<String> for SnapshotData {
    fn from(v: String) -> Self {
        SnapshotData::Text(v)
    }
}
