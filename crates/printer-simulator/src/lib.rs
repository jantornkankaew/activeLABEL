//! Fault-injecting TCP printer simulator for QA & flow-control testing.
//! Models small receive buffers, slow processing, and mid-stream disconnects.

#![forbid(unsafe_code)]

use std::net::SocketAddr;
use std::sync::Arc;
use tokio::io::AsyncReadExt;
use tokio::net::TcpListener;
use tokio::sync::Mutex;
use tokio::time::{sleep, Duration};

#[derive(Debug, Clone, Copy)]
pub enum SimulatorFaultMode {
    Normal,
    SlowDrain { delay_ms: u64 },
    DisconnectAfterBytes(usize),
}

pub struct SimulatedPrinterHandle {
    pub addr: SocketAddr,
    pub received_bytes: Arc<Mutex<Vec<u8>>>,
}

impl SimulatedPrinterHandle {
    pub async fn start(
        read_chunk_size: usize,
        fault_mode: SimulatorFaultMode,
    ) -> std::io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let received_bytes = Arc::new(Mutex::new(Vec::new()));
        let storage = Arc::clone(&received_bytes);

        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let storage = Arc::clone(&storage);
                tokio::spawn(async move {
                    let mut buf = vec![0u8; read_chunk_size.max(1)];
                    let mut total_read = 0usize;
                    loop {
                        match socket.read(&mut buf).await {
                            Ok(0) => break,
                            Ok(n) => {
                                total_read += n;
                                storage.lock().await.extend_from_slice(&buf[..n]);
                                match fault_mode {
                                    SimulatorFaultMode::Normal => {}
                                    SimulatorFaultMode::SlowDrain { delay_ms } => {
                                        sleep(Duration::from_millis(delay_ms)).await;
                                    }
                                    SimulatorFaultMode::DisconnectAfterBytes(limit) => {
                                        if total_read >= limit {
                                            drop(socket);
                                            break;
                                        }
                                    }
                                }
                            }
                            Err(_) => break,
                        }
                    }
                });
            }
        });

        Ok(Self {
            addr,
            received_bytes,
        })
    }
}
