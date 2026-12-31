$(function () {
  $('#search').on('click', function () {
    $.get('/api/lots', { status: 'RECEIVED' });
  });
  $('#inspect').click(function () {
    var lotNo = $('#lotNo').val();
    $.post('/api/lots/' + lotNo + '/inspect', { inspectionId: 1, result: 'OK' });
  });
  $('#clear').on('click', function () {
    var lotNo = $('#lotNo').val();
    $.ajax({ url: '/api/lots/' + lotNo + '/inspections', type: 'DELETE' });
  });
});
