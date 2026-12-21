interface Env {
  HEALTH_URL: string;
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      fetch(env.HEALTH_URL).then(
        (res) => console.log(`health ${res.status}`),
        (err) => console.error('health ping failed', err),
      ),
    );
  },
} satisfies ExportedHandler<Env>;
