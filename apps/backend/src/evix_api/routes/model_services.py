from fastapi import Request, Depends
from fastapi.responses import Response
from evix_api.requests import body
from application.services.model_services import ModelConfigurationService

def register_routes(app, *, settings, db, auth, lock_user, operation, settings_input, owned_service):
    service = ModelConfigurationService(settings=settings, lock_user=lock_user, operation=operation, settings_input=settings_input, owned_service=owned_service)

    @app.get('/api/services')
    def services(user=Depends(auth), session=Depends(db)):
        return service.services(user=user, session=session)

    @app.get('/api/services/neural-presets')
    def neural_presets(role_binding: str | None = None, user=Depends(auth)):
        return service.neural_presets(role_binding)

    @app.post('/api/services/neural-presets/config')
    async def neural_service_config(request: Request, user=Depends(auth)):
        data = await body(request, ('presetId', 'baseUrl'), ('maxOutputTokens',), limit=2048)
        return service.neural_service_config(data)

    @app.get('/api/services/hybrid-plan')
    def hybrid_plan(user=Depends(auth)):
        return service.hybrid_plan()

    @app.get('/api/services/managed-status')
    def managed_status(user=Depends(auth)):
        return service.managed_status(user=user)

    @app.post('/api/services/managed-provision')
    def provision_managed(user=Depends(auth), session=Depends(db)):
        return service.provision_managed(user=user, session=session)

    @app.get('/api/services/credit-vouchers')
    def list_credit_vouchers(user=Depends(auth), session=Depends(db)):
        return service.list_vouchers(user=user, session=session)

    @app.post('/api/services/credit-vouchers', status_code=201)
    async def create_credit_voucher(request: Request, user=Depends(auth), session=Depends(db)):
        data = await body(request, ('label', 'creditsAmount'), ('planTier', 'maxUses', 'days'), limit=2048)
        return service.create_voucher(user=user, session=session, data=data)

    @app.post('/api/services/credit-vouchers/{voucher_id}/revoke')
    def revoke_credit_voucher(voucher_id: str, user=Depends(auth), session=Depends(db)):
        return service.revoke_voucher(user=user, session=session, voucher_id=voucher_id)

    @app.post('/api/services', status_code=201)
    async def create_service(request: Request, user=Depends(auth), session=Depends(db)):
        data = await body(request, ('label', 'provider', 'baseUrl', 'model', 'maxOutputTokens', 'capabilities', 'apiKey', 'idempotencyKey'), limit=8192)
        return await service.create_service(user=user, session=session, data=data)

    @app.put('/api/services/{service_id}')
    async def edit_service(service_id: str, request: Request, user=Depends(auth), session=Depends(db)):
        data = await body(request, ('label', 'provider', 'baseUrl', 'model', 'maxOutputTokens', 'capabilities', 'expectedRevision', 'idempotencyKey'), ('apiKey',), limit=8192)
        return await service.edit_service(service_id=service_id, user=user, session=session, data=data)

    @app.delete('/api/services/{service_id}', status_code=204)
    async def remove_service(service_id: str, request: Request, user=Depends(auth), session=Depends(db)):
        data = await body(request, ('expectedRevision', 'idempotencyKey'), limit=1024)
        await service.remove_service(service_id=service_id, user=user, session=session, data=data)
        return Response(status_code=204)
