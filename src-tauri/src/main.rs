// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(code) = ipchm_lib::run_elevated_if_requested() {
        std::process::exit(code);
    }
    ipchm_lib::run()
}
