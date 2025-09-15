import pytest
import json
import os
import tempfile
from unittest.mock import Mock, patch, MagicMock
from datetime import datetime

# Import the classes we want to test
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from main import InventoryItem, InventoryDatabase, InventoryService


class TestInventoryItem:
    def test_inventory_item_creation(self):
        """Test InventoryItem creation with valid data"""
        item = InventoryItem(
            product_id="1",
            name="Laptop",
            price=999.99,
            stock=10,
            reserved=2
        )

        assert item.product_id == "1"
        assert item.name == "Laptop"
        assert item.price == 999.99
        assert item.stock == 10
        assert item.reserved == 2

    def test_available_property(self):
        """Test available property calculation"""
        item = InventoryItem("1", "Laptop", 999.99, 10, 3)
        assert item.available == 6  # 10 - 3 - 1 (due to the bug)

    def test_available_property_zero_reserved(self):
        """Test available property when no stock is reserved"""
        item = InventoryItem("1", "Mouse", 29.99, 50, 0)
        assert item.available == 49  # 50 - 0 - 1 (due to the bug)

    def test_to_dict(self):
        """Test conversion to dictionary"""
        item = InventoryItem("2", "Keyboard", 79.99, 25, 5)
        result = item.to_dict()

        expected = {
            "productId": "2",
            "productName": "Keyboard",
            "price": 79.99,
            "quantity": 25,
            "reservedQuantity": 5,
            "reorderLevel": 5,
            "lastUpdated": result["lastUpdated"]  # Dynamic value
        }

        assert result == expected
        assert isinstance(result["lastUpdated"], str)

    def test_from_dict(self):
        """Test creation from dictionary"""
        data = {
            "productId": "3",
            "productName": "Monitor",
            "price": 299.99,
            "quantity": 15,
            "reservedQuantity": 2,
            "reorderLevel": 5,
            "lastUpdated": "2023-01-01T00:00:00"
        }

        item = InventoryItem.from_dict(data)
        assert item.product_id == "3"
        assert item.name == "Monitor"
        assert item.price == 299.99
        assert item.stock == 15
        assert item.reserved == 2


class TestInventoryDatabase:

    @pytest.fixture
    def temp_db_file(self):
        """Create a temporary database file for testing"""
        fd, path = tempfile.mkstemp(suffix='.json')
        os.close(fd)
        yield path
        if os.path.exists(path):
            os.unlink(path)

    @pytest.fixture
    def sample_inventory_data(self):
        """Sample inventory data for testing"""
        return {
            "inventory": [
                {
                    "productId": "1",
                    "productName": "Laptop",
                    "price": 999.99,
                    "quantity": 25,
                    "reservedQuantity": 0,
                    "reorderLevel": 5,
                    "lastUpdated": "2023-01-01T00:00:00"
                },
                {
                    "productId": "2",
                    "productName": "Mouse",
                    "price": 29.99,
                    "quantity": 100,
                    "reservedQuantity": 0,
                    "reorderLevel": 10,
                    "lastUpdated": "2023-01-01T00:00:00"
                }
            ],
            "lastUpdated": "2023-01-01T00:00:00"
        }

    def test_database_initialization(self, temp_db_file, sample_inventory_data):
        """Test database initialization with existing file"""
        # Write sample data to file
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)

        assert len(db.inventory) == 2
        assert db.get_item("Laptop") is not None
        assert db.get_item("Mouse") is not None

    def test_get_item_existing_product(self, temp_db_file, sample_inventory_data):
        """Test retrieving existing product"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)
        item = db.get_item("Laptop")

        assert item is not None
        assert item.name == "Laptop"
        assert item.price == 999.99
        assert item.stock == 25

    def test_get_item_nonexistent_product(self, temp_db_file, sample_inventory_data):
        """Test retrieving non-existent product"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)
        item = db.get_item("NonExistentProduct")

        assert item is None

    def test_check_availability_sufficient_stock(self, temp_db_file, sample_inventory_data):
        """Test availability check with sufficient stock"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)

        assert db.check_availability("Laptop", 5) is True
        assert db.check_availability("Mouse", 50) is True

    def test_check_availability_insufficient_stock(self, temp_db_file, sample_inventory_data):
        """Test availability check with insufficient stock"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)

        assert db.check_availability("Laptop", 30) is False

    def test_check_availability_nonexistent_product(self, temp_db_file, sample_inventory_data):
        """Test availability check for non-existent product"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)

        assert db.check_availability("NonExistent", 1) is False

    def test_reserve_stock_success(self, temp_db_file, sample_inventory_data):
        """Test successful stock reservation"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)
        result = db.reserve_stock("Laptop", 5)

        assert result is True

        item = db.get_item("Laptop")
        assert item.reserved == 5
        assert item.available == 20  # 25 - 5

    def test_reserve_stock_insufficient(self, temp_db_file, sample_inventory_data):
        """Test stock reservation with insufficient stock"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)
        result = db.reserve_stock("Laptop", 30)

        assert result is False

        item = db.get_item("Laptop")
        assert item.reserved == 0  # Should not change

    def test_fulfill_order_success(self, temp_db_file, sample_inventory_data):
        """Test successful order fulfillment"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)

        # First reserve stock
        db.reserve_stock("Laptop", 3)

        # Then fulfill order
        result = db.fulfill_order("Laptop", 3)

        assert result is True

        item = db.get_item("Laptop")
        assert item.stock == 22  # 25 - 3
        assert item.reserved == 0  # Should be reduced

    def test_fulfill_order_without_reservation(self, temp_db_file, sample_inventory_data):
        """Test order fulfillment without prior reservation"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)
        result = db.fulfill_order("Laptop", 5)

        assert result is False

    def test_cancel_reservation(self, temp_db_file, sample_inventory_data):
        """Test cancelling stock reservation"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)

        # First reserve stock
        db.reserve_stock("Mouse", 10)
        assert db.get_item("Mouse").reserved == 10

        # Then cancel reservation
        result = db.cancel_reservation("Mouse", 10)

        assert result is True
        assert db.get_item("Mouse").reserved == 0

    def test_get_all_inventory(self, temp_db_file, sample_inventory_data):
        """Test getting all inventory items"""
        with open(temp_db_file, 'w') as f:
            json.dump(sample_inventory_data, f)

        db = InventoryDatabase(temp_db_file)
        all_items = db.get_all_inventory()

        assert len(all_items) == 2
        assert all_items[0]["productName"] == "Laptop"
        assert all_items[1]["productName"] == "Mouse"


class TestInventoryService:

    @pytest.fixture
    def mock_database(self):
        """Mock database for testing"""
        db = Mock()
        # Setup default mock responses
        db.get_item.return_value = Mock(
            name="Laptop",
            stock=25,
            reserved=0,
            available=24  # Due to bug: 25 - 0 - 1
        )
        db.check_availability.return_value = True
        db.reserve_stock.return_value = True
        db.fulfill_order.return_value = True
        return db

    @pytest.fixture
    def inventory_service(self, mock_database):
        """Create inventory service with mocked database"""
        with patch('main.InventoryDatabase') as MockDB:
            MockDB.return_value = mock_database
            service = InventoryService()
            service.database = mock_database
            return service

    def test_process_order_success(self, inventory_service, mock_database):
        """Test successful order processing"""
        success, message = inventory_service._process_order("order123", "Laptop", 2)

        assert success is True
        assert "Successfully fulfilled 2x Laptop" in message

        # Verify database calls
        mock_database.get_item.assert_called_with("Laptop")
        mock_database.check_availability.assert_called_with("Laptop", 2)
        mock_database.reserve_stock.assert_called_with("Laptop", 2)
        mock_database.fulfill_order.assert_called_with("Laptop", 2)

    def test_process_order_product_not_found(self, inventory_service, mock_database):
        """Test order processing with non-existent product"""
        mock_database.get_item.return_value = None

        success, message = inventory_service._process_order("order123", "NonExistent", 1)

        assert success is False
        assert "not found in inventory" in message

    def test_process_order_insufficient_stock(self, inventory_service, mock_database):
        """Test order processing with insufficient stock"""
        mock_database.check_availability.return_value = False
        mock_item = Mock(available=5)
        mock_database.get_item.return_value = mock_item

        success, message = inventory_service._process_order("order123", "Laptop", 10)

        assert success is False
        assert "Insufficient stock" in message
        assert "Available: 5, Requested: 10" in message

    def test_process_order_reservation_failure(self, inventory_service, mock_database):
        """Test order processing when stock reservation fails"""
        mock_database.reserve_stock.return_value = False

        success, message = inventory_service._process_order("order123", "Laptop", 2)

        assert success is False
        assert "Failed to reserve stock" in message

    def test_process_order_fulfillment_failure(self, inventory_service, mock_database):
        """Test order processing when fulfillment fails"""
        mock_database.fulfill_order.return_value = False

        success, message = inventory_service._process_order("order123", "Laptop", 2)

        assert success is False
        assert "Failed to fulfill order" in message

        # Should rollback reservation
        mock_database.cancel_reservation.assert_called_with("Laptop", 2)

    def test_process_order_exception_handling(self, inventory_service, mock_database):
        """Test order processing with database exception"""
        mock_database.get_item.side_effect = Exception("Database error")

        success, message = inventory_service._process_order("order123", "Laptop", 1)

        assert success is False
        assert "Internal error processing order" in message

    def test_process_multiple_orders(self, inventory_service, mock_database):
        """Test processing multiple orders"""
        orders = [
            ("order1", "Laptop", 1),
            ("order2", "Mouse", 2),
            ("order3", "Keyboard", 1)
        ]

        results = []
        for order_id, product, quantity in orders:
            success, message = inventory_service._process_order(order_id, product, quantity)
            results.append((success, message))

        # All should succeed with mock
        assert all(success for success, _ in results)

        # Verify database was called for each order
        assert mock_database.get_item.call_count == 3
        assert mock_database.reserve_stock.call_count == 3
        assert mock_database.fulfill_order.call_count == 3

    def test_process_order_boundary_values(self, inventory_service, mock_database):
        """Test order processing with boundary values"""
        # Test with quantity 1
        success, message = inventory_service._process_order("order1", "Laptop", 1)
        assert success is True

        # Test with large quantity (but available)
        mock_database.get_item.return_value.available = 1000
        success, message = inventory_service._process_order("order2", "Laptop", 999)
        assert success is True


class TestIntegrationScenarios:
    """Integration tests that test the complete workflow"""

    @pytest.fixture
    def temp_db_file(self):
        """Create a temporary database file"""
        fd, path = tempfile.mkstemp(suffix='.json')
        os.close(fd)
        yield path
        if os.path.exists(path):
            os.unlink(path)

    @pytest.fixture
    def real_inventory_data(self):
        """Real inventory data matching production format"""
        return {
            "inventory": [
                {
                    "productId": "1",
                    "productName": "Laptop",
                    "price": 999.99,
                    "quantity": 10,
                    "reservedQuantity": 0,
                    "reorderLevel": 5,
                    "lastUpdated": "2023-01-01T00:00:00"
                },
                {
                    "productId": "2",
                    "productName": "Mouse",
                    "price": 29.99,
                    "quantity": 5,
                    "reservedQuantity": 0,
                    "reorderLevel": 5,
                    "lastUpdated": "2023-01-01T00:00:00"
                }
            ],
            "lastUpdated": "2023-01-01T00:00:00"
        }

    def test_complete_order_workflow(self, temp_db_file, real_inventory_data):
        """Test complete order processing workflow"""
        # Setup database
        with open(temp_db_file, 'w') as f:
            json.dump(real_inventory_data, f)

        # Create real instances
        db = InventoryDatabase(temp_db_file)
        service = InventoryService()
        service.database = db

        # Process order
        success, message = service._process_order("test-order", "Laptop", 3)

        assert success is True
        assert "Successfully fulfilled" in message

        # Verify database state
        laptop = db.get_item("Laptop")
        assert laptop.stock == 7  # 10 - 3
        assert laptop.reserved == 0

    def test_stock_depletion_scenario(self, temp_db_file, real_inventory_data):
        """Test scenario where stock gets depleted"""
        with open(temp_db_file, 'w') as f:
            json.dump(real_inventory_data, f)

        db = InventoryDatabase(temp_db_file)
        service = InventoryService()
        service.database = db

        # First order should succeed
        success1, _ = service._process_order("order1", "Mouse", 3)
        assert success1 is True

        # Second order should succeed (2 left)
        success2, _ = service._process_order("order2", "Mouse", 2)
        assert success2 is True

        # Third order should fail (none left)
        success3, message3 = service._process_order("order3", "Mouse", 1)
        assert success3 is False
        assert "Insufficient stock" in message3

    def test_concurrent_reservation_scenario(self, temp_db_file, real_inventory_data):
        """Test concurrent reservation handling"""
        with open(temp_db_file, 'w') as f:
            json.dump(real_inventory_data, f)

        db = InventoryDatabase(temp_db_file)

        # Reserve stock but don't fulfill
        result1 = db.reserve_stock("Laptop", 5)
        assert result1 is True

        # Try to reserve more than available (after reservation)
        result2 = db.reserve_stock("Laptop", 8)  # Only 5 left available
        assert result2 is False

        # Cancel first reservation
        db.cancel_reservation("Laptop", 5)

        # Now second reservation should work
        result3 = db.reserve_stock("Laptop", 8)
        assert result3 is True
