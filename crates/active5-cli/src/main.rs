#![forbid(unsafe_code)]

use active5_cli::execute_cli;
use std::io::{self, BufReader};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("mcp") {
        let stdin = io::stdin();
        let stdout = io::stdout();
        if let Err(e) = active5_mcp::run_stdio_server(BufReader::new(stdin.lock()), stdout.lock()) {
            eprintln!("MCP server error: {e}");
            std::process::exit(1);
        }
        return;
    }

    match execute_cli(&args) {
        Ok(out) => println!("{out}"),
        Err(err) => {
            eprintln!("Error: {err}");
            std::process::exit(1);
        }
    }
}
