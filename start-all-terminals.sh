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

# Health check function
check_service_health() {
    local service_name="$1"
    local health_url="$2"
    local max_attempts=10
    local attempt=1

    echo "Waiting for $service_name to be healthy..."

    while [ $attempt -le $max_attempts ]; do
        if curl -s -f "$health_url" >/dev/null 2>&1; then
            echo "✅ $service_name is healthy"
            return 0
        fi

        echo "⏳ Attempt $attempt/$max_attempts: $service_name not ready, waiting 10 seconds..."
        sleep 10
        attempt=$((attempt + 1))
    done

    echo "❌ $service_name failed to become healthy after $max_attempts attempts"
    return 1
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
    pkill -f "node.*server.js" 2>/dev/null || true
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

    echo "🚀 Starting microservices in order..."

    # Step 1: Start Data Service (must start first)
    echo "1️⃣ Starting Data Service..."
    spawn_terminal "Data Service" "npm install && npm run dev" "$current_dir/data-service"

    # Wait for Data Service to be healthy
    if ! check_service_health "Data Service" "http://localhost:3002/health"; then
        echo "❌ Data Service failed to start. Aborting startup."
        cleanup
        exit 1
    fi

    # Step 2: Start Order Service (depends on Data Service)
    echo "2️⃣ Starting Order Service..."
    spawn_terminal "Order Service" "npm install && npm run dev" "$current_dir/order-service"

    # Wait for Order Service to be healthy
    if ! check_service_health "Order Service" "http://localhost:3001/health"; then
        echo "❌ Order Service failed to start. Aborting startup."
        cleanup
        exit 1
    fi

    # Step 3: Start Inventory Service (depends on Data Service)
    echo "3️⃣ Starting Inventory Service..."
    spawn_terminal "Inventory Service" "pip install -r requirements.txt && python src/main.py --start-service" "$current_dir/inventory-service"

    # Give Inventory Service time to connect to RabbitMQ and Data Service
    echo "⏳ Waiting for Inventory Service to initialize..."
    sleep 15

    # Step 4: Start Web Dashboard
    echo "4️⃣ Starting Web Dashboard..."
    spawn_terminal "Web Dashboard" "python3 -m http.server 8080" "$current_dir/web-dashboard"

    echo ""
    echo "✅ All services started successfully!"
    echo "🌐 Web Dashboard: http://localhost:8080"
    echo "📋 Order Service API: http://localhost:3001/health"
    echo "💾 Data Service API: http://localhost:3002/health"
    echo "🐰 RabbitMQ Management: http://localhost:15672 (admin/admin123)"
    echo ""
    echo "Press Ctrl+C to stop all services."

    # Wait for user interrupt
    while true; do
        sleep 1
    done
}

main "$@"
