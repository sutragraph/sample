#!/bin/bash

# Simple terminal spawner for microservices
set -e

# Array to track spawned terminal PIDs
TERMINAL_PIDS=()

# Terminal detection
TERMINAL=""

detect_terminal() {
    if command -v gnome-terminal >/dev/null 2>&1; then
        TERMINAL="gnome-terminal"
    elif command -v konsole >/dev/null 2>&1; then
        TERMINAL="konsole"
    elif command -v xfce4-terminal >/dev/null 2>&1; then
        TERMINAL="xfce4-terminal"
    elif command -v xterm >/dev/null 2>&1; then
        TERMINAL="xterm"
    elif command -v kitty >/dev/null 2>&1; then
        TERMINAL="kitty"
    elif command -v alacritty >/dev/null 2>&1; then
        TERMINAL="alacritty"
    elif command -v terminator >/dev/null 2>&1; then
        TERMINAL="terminator"
    else
        echo "No supported terminal found"
        exit 1
    fi
}

# Spawn terminal with command
spawn_terminal() {
    local title="$1"
    local command="$2"
    local working_dir="$3"

    case $TERMINAL in
        "gnome-terminal")
            gnome-terminal --title="$title" --working-directory="$working_dir" -- bash -c "$command" &
            TERMINAL_PIDS+=($!)
            ;;
        "konsole")
            konsole --new-tab --title "$title" --workdir "$working_dir" -e bash -c "$command" &
            TERMINAL_PIDS+=($!)
            ;;
        "xfce4-terminal")
            xfce4-terminal --title="$title" --working-directory="$working_dir" --command="bash -c '$command'" &
            TERMINAL_PIDS+=($!)
            ;;
        "terminator")
            terminator --title="$title" --working-directory="$working_dir" --command="bash -c '$command'" &
            TERMINAL_PIDS+=($!)
            ;;
        "kitty")
            kitty --title="$title" --directory="$working_dir" bash -c "$command" &
            TERMINAL_PIDS+=($!)
            ;;
        "alacritty")
            alacritty --title "$title" --working-directory "$working_dir" -e bash -c "$command" &
            TERMINAL_PIDS+=($!)
            ;;
        "xterm")
            xterm -title "$title" -e "cd '$working_dir' && $command" &
            TERMINAL_PIDS+=($!)
            ;;
    esac

    sleep 0.5
}

# Cleanup function
cleanup() {
    echo "Stopping all terminal services..."
    for pid in "${TERMINAL_PIDS[@]}"; do
        if kill -0 "$pid" 2>/dev/null; then
            kill "$pid" 2>/dev/null || true
        fi
    done

    # Also kill the actual service processes
    pkill -f "python3 -m http.server 8080" 2>/dev/null || true
    pkill -f "node.*api.js" 2>/dev/null || true
    pkill -f "python.*main.py" 2>/dev/null || true

    echo "All services stopped."
    exit 0
}

# Set up trap to handle Ctrl+C
trap cleanup INT TERM

# Main execution
main() {
    detect_terminal

    local current_dir=$(pwd)

    # Start Web Dashboard
    spawn_terminal "Web Dashboard" "python3 -m http.server 8080" "$current_dir/web-dashboard"

    # Start Order Service
    spawn_terminal "Order Service" "node dist/api.js" "$current_dir/order-service"

    # Start Inventory Service
    spawn_terminal "Inventory Service" "source venv/bin/activate && python src/main.py --start-service" "$current_dir/inventory-service"

    echo "Services started. Press Ctrl+C to stop all services."

    # Wait for user interrupt
    while true; do
        sleep 1
    done
}

main "$@"
