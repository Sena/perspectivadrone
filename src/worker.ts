// O EmDash 1.7 exige o entrypoint nomeado para a purga agendada do Workers
// Cache: com o export object-style antigo o `scheduled` continua rodando, mas a
// invalidação não chega ao cache. O `EmDashWorker` já traz o `scheduled`.
export {
	EmDashRoom,
	EmDashRoomSite,
	EmDashWorker as default,
	PluginBridge,
} from "@emdash-cms/cloudflare/worker";
