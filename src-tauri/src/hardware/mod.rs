use serde::{Deserialize, Serialize};
use std::process::Command;
use sysinfo::System;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareSnapshot {
    pub ram_used_gb: f64,
    pub ram_total_gb: f64,
    pub cpu_cores: usize,
    pub gpu_backend: String,
    pub gpu_name: Option<String>,
    pub vram_used_gb: Option<f64>,
    pub vram_total_gb: Option<f64>,
}

fn probe_nvidia_gpu() -> Option<(String, f64, f64)> {
    let mut cmd = Command::new("nvidia-smi");
    cmd.args([
        "--query-gpu=name,memory.used,memory.total",
        "--format=csv,noheader,nounits",
    ]);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }

    let line = String::from_utf8_lossy(&output.stdout)
        .lines()
        .next()?
        .trim()
        .to_string();
    let parts: Vec<&str> = line.split(',').map(|s| s.trim()).collect();
    if parts.len() < 3 {
        return None;
    }

    let name = parts[0].to_string();
    let used_mb: f64 = parts[1].parse().ok()?;
    let total_mb: f64 = parts[2].parse().ok()?;
    Some((name, used_mb / 1024.0, total_mb / 1024.0))
}

pub fn collect_hardware_snapshot() -> HardwareSnapshot {
    let mut sys = System::new();
    sys.refresh_memory();
    sys.refresh_cpu_all();

    let bytes_to_gb = |b: u64| (b as f64) / (1024.0 * 1024.0 * 1024.0);
    let ram_total_gb = bytes_to_gb(sys.total_memory());
    let ram_used_gb = bytes_to_gb(sys.used_memory());
    let cpu_cores = sys.cpus().len();

    if let Some((gpu_name, vram_used, vram_total)) = probe_nvidia_gpu() {
        return HardwareSnapshot {
            ram_used_gb,
            ram_total_gb,
            cpu_cores,
            gpu_backend: "CUDA".to_string(),
            gpu_name: Some(gpu_name),
            vram_used_gb: Some(vram_used),
            vram_total_gb: Some(vram_total),
        };
    }

    #[cfg(target_os = "macos")]
    let gpu_backend = "Metal".to_string();
    #[cfg(not(target_os = "macos"))]
    let gpu_backend = "CPU / Vulkan".to_string();

    HardwareSnapshot {
        ram_used_gb,
        ram_total_gb,
        cpu_cores,
        gpu_backend,
        gpu_name: None,
        vram_used_gb: None,
        vram_total_gb: None,
    }
}
