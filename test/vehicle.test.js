const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const { createVehicleModel } = require("../models/Vehicle");

function createFakeVehiclesCollection() {
  const documents = [];

  return {
    documents,

    async insertOne(document) {
      const _id = new ObjectId();
      documents.push({ _id, ...document });
      return { insertedId: _id };
    },

    async findOne(filter) {
      return documents.find((document) => {
        if (filter._id) {
          return document._id.equals(filter._id);
        }

        if (filter.report_id) {
          return document.report_id.equals(filter.report_id);
        }

        return false;
      }) || null;
    },
  };
}

function setup() {
  const vehicles = createFakeVehiclesCollection();

  const database = {
    vehicles: async () => vehicles,
  };

  return {
    Vehicle: createVehicleModel(database),
    vehicles,
  };
}

const vehicleData = {
  report_id: new ObjectId().toString(),
  reported_by: new ObjectId().toString(),
  vehicle_image: "https://example.com/car.jpg",
  location: "Cairo",
  masked_plate: "ABC***",
  brand: "Toyota",
  model: "Corolla",
  color: "White",
};

test("createVehicle creates a vehicle with the correct fields", async () => {
  const { Vehicle, vehicles } = setup();

  const vehicle = await Vehicle.createVehicle(vehicleData);

  assert.ok(vehicle.vehicle_id);
  assert.equal(vehicle.report_id, vehicleData.report_id);
  assert.equal(vehicle.reported_by, vehicleData.reported_by);
  assert.equal(vehicle.brand, "Toyota");
  assert.equal(vehicle.model, "Corolla");
  assert.equal(vehicle.status, "available");
  assert.ok(vehicle.created_at instanceof Date);
  assert.ok(vehicle.updated_at instanceof Date);
  assert.equal(vehicles.documents.length, 1);
});

test("createVehicle stores report and user IDs as ObjectIds", async () => {
  const { Vehicle, vehicles } = setup();

  await Vehicle.createVehicle(vehicleData);

  const stored = vehicles.documents[0];

  assert.ok(stored.report_id instanceof ObjectId);
  assert.ok(stored.reported_by instanceof ObjectId);
});

test("getVehicleById returns an existing vehicle", async () => {
  const { Vehicle } = setup();

  const created = await Vehicle.createVehicle(vehicleData);
  const vehicle = await Vehicle.getVehicleById(created.vehicle_id);

  assert.equal(vehicle.vehicle_id, created.vehicle_id);
  assert.equal(vehicle.brand, "Toyota");
});

test("getVehicleById returns undefined for an invalid ID", async () => {
  const { Vehicle } = setup();

  const vehicle = await Vehicle.getVehicleById("invalid-id");

  assert.equal(vehicle, undefined);
});

test("getVehicleByReportId returns the vehicle linked to a report", async () => {
  const { Vehicle } = setup();

  const created = await Vehicle.createVehicle(vehicleData);
  const vehicle = await Vehicle.getVehicleByReportId(vehicleData.report_id);

  assert.equal(vehicle.vehicle_id, created.vehicle_id);
  assert.equal(vehicle.report_id, vehicleData.report_id);
});

test("getVehicleByReportId returns undefined for an unknown report", async () => {
  const { Vehicle } = setup();

  const vehicle = await Vehicle.getVehicleByReportId(
    new ObjectId().toString()
  );

  assert.equal(vehicle, undefined);
});

test("getVehicleByReportId returns undefined for an invalid report ID", async () => {
  const { Vehicle } = setup();

  const vehicle = await Vehicle.getVehicleByReportId("invalid-id");

  assert.equal(vehicle, undefined);
});
