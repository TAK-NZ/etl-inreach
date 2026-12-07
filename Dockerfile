FROM public.ecr.aws/lambda/nodejs:24
# Test mode (simulated devices) is only offered in images built with
# --build-arg ENABLE_TEST_MODE=true. Production builds leave it unset.
ARG ENABLE_TEST_MODE=false
ENV ENABLE_TEST_MODE=${ENABLE_TEST_MODE}
COPY . ${LAMBDA_TASK_ROOT}/
RUN npm install \
    && npm run build
CMD ["dist/task.handler"]
