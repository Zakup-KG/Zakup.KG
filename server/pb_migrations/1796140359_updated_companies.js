/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_3866053794")

  // update collection data
  unmarshal({
    "createRule": "@request.auth.collectionName = 'users'"
  }, collection)

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_3866053794")

  // update collection data
  unmarshal({
    "createRule": "(@request.auth.collectionName = 'admins' && @request.auth.active = true) || (@request.auth.collectionName = 'users' && @request.auth.blocked = false && @request.auth.role != 'courier' && @request.auth.company = '' && @request.body.status:isset = false && @request.body.block_reason:isset = false)"
  }, collection)

  return app.save(collection)
})
