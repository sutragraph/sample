#!/bin/bash

# Test Runner for Microservices Order Processing System
# Runs both Order Service (TypeScript/Jest) and Inventory Service (Python/Pytest) tests

set -e  # Exit on any error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Function to print colored output
print_status() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Function to check if command exists
command_exists() {
    command -v "$1" >/dev/null 2>&1
}

# Track test results
ORDER_SERVICE_PASSED=false
INVENTORY_SERVICE_PASSED=false

echo "🧪 Microservices Test Suite Runner"
echo "=================================="
echo ""

# Get script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" &> /dev/null && pwd)"
PROJECT_ROOT="$SCRIPT_DIR"

print_status "Project root: $PROJECT_ROOT"
echo ""

# =============================================================================
# ORDER SERVICE TESTS (TypeScript/Jest)
# =============================================================================

print_status "Running Order Service Tests (TypeScript/Jest)..."
echo ""

cd "$PROJECT_ROOT/order-service"

# Check if Node.js is installed
if ! command_exists node; then
    print_error "Node.js is not installed. Please install Node.js 18+ to run Order Service tests."
    exit 1
fi

# Check if npm is installed
if ! command_exists npm; then
    print_error "npm is not installed. Please install npm to run Order Service tests."
    exit 1
fi

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
    print_warning "Node modules not found. Installing dependencies..."
    npm install
fi

# Check if TypeScript build is needed
if [ ! -d "dist" ] || [ "src" -nt "dist" ]; then
    print_status "Building TypeScript files..."
    npm run build
fi

# Run tests
print_status "Executing Jest tests..."
echo "----------------------------------------"

if npm test; then
    print_success "Order Service tests passed! ✅"
    ORDER_SERVICE_PASSED=true
else
    print_error "Order Service tests failed! ❌"
    ORDER_SERVICE_PASSED=false
fi

echo ""
echo "----------------------------------------"
echo ""

# =============================================================================
# INVENTORY SERVICE TESTS (Python/Pytest)
# =============================================================================

print_status "Running Inventory Service Tests (Python/Pytest)..."
echo ""

cd "$PROJECT_ROOT/inventory-service"

# Check if Python is installed
if ! command_exists python3; then
    if ! command_exists python; then
        print_error "Python is not installed. Please install Python 3.11+ to run Inventory Service tests."
        exit 1
    else
        PYTHON_CMD="python"
    fi
else
    PYTHON_CMD="python3"
fi

print_status "Using Python: $PYTHON_CMD"

# Check Python version
PYTHON_VERSION=$($PYTHON_CMD --version 2>&1)
print_status "Python version: $PYTHON_VERSION"

# Check if virtual environment exists
if [ ! -d "venv" ]; then
    print_warning "Virtual environment not found. Creating one..."
    $PYTHON_CMD -m venv venv
fi

# Activate virtual environment
print_status "Activating virtual environment..."
source venv/bin/activate

# Check if requirements are installed
if [ ! -f "venv/pyvenv.cfg" ] || [ "requirements.txt" -nt "venv/pyvenv.cfg" ]; then
    print_status "Installing Python dependencies..."
    pip install -r requirements.txt
fi

# Check if pytest is available
if ! command_exists pytest; then
    print_error "pytest is not available. Installing..."
    pip install pytest pytest-cov
fi

# Run tests
print_status "Executing Pytest tests..."
echo "----------------------------------------"

if pytest tests/ -v --tb=short; then
    print_success "Inventory Service tests passed! ✅"
    INVENTORY_SERVICE_PASSED=true
else
    print_error "Inventory Service tests failed! ❌"
    INVENTORY_SERVICE_PASSED=false
fi

echo ""
echo "----------------------------------------"
echo ""

# =============================================================================
# SUMMARY
# =============================================================================

echo "📊 Test Results Summary"
echo "======================="
echo ""

if [ "$ORDER_SERVICE_PASSED" = true ]; then
    print_success "Order Service (TypeScript/Jest): PASSED"
else
    print_error "Order Service (TypeScript/Jest): FAILED"
fi

if [ "$INVENTORY_SERVICE_PASSED" = true ]; then
    print_success "Inventory Service (Python/Pytest): PASSED"
else
    print_error "Inventory Service (Python/Pytest): FAILED"
fi

echo ""

# Overall result
if [ "$ORDER_SERVICE_PASSED" = true ] && [ "$INVENTORY_SERVICE_PASSED" = true ]; then
    print_success "🎉 All tests passed!"
    echo ""
    echo "The AI agents can now work on fixing any issues found during development."
    exit 0
else
    print_error "💥 Some tests failed!"
    echo ""
    echo "This is expected for the AI agent comparison demo."
    echo "The failing tests represent realistic bugs that AI agents should fix."
    echo ""
    echo "Failed test categories likely include:"
    echo "  • Business logic errors (price calculations, stock management)"
    echo "  • Edge case handling (negative values, boundary conditions)"
    echo "  • Data validation issues"
    echo "  • Integration problems between services"
    echo ""
    exit 1
fi
